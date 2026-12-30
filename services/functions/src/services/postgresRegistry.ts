import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { AppError } from '../errors/AppError.js';
import { config, isDevelopment } from '../config.js';
import type {
  Account, AlertMusicTrack, CreatorSettings, Gift, QueueItem, SessionUser, StudioVideoClip, Subscription,
  SubscriptionAuditEntry, SubscriptionPlan, SubscriptionPlanId
} from '../../../shared/types/entities.js';
import type { ServiceRegistry } from './interfaces.js';
import { deliverOtp } from './otpDelivery.js';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  createTakoOverlayToken,
  hashTakoOverlayToken,
  isUuidAccountId,
  verifyTakoOverlayToken as matchesTakoOverlayToken,
  verifyTakoSignature
} from './takoWebhook.js';

const plans: Record<SubscriptionPlanId, SubscriptionPlan> = {
  free_trial: { id: 'free_trial', name: 'Free Trial', price: 0, durationMonths: 0, free: true },
  monthly: { id: 'monthly', name: 'Monthly', price: 90000, durationMonths: 1, free: false },
  five_months: { id: 'five_months', name: 'Five Months', price: 300000, durationMonths: 5, free: false },
  annual: { id: 'annual', name: 'Annual', price: 600000, durationMonths: 12, free: false }
};
const maxStudioVideoBytes = 25 * 1024 * 1024;
const maxAccountStudioVideoBytes = 100 * 1024 * 1024;

const defaultSettings: CreatorSettings = {
  voice: 'Indonesian Clara',
  volume: 78,
  speechRate: 1,
  incomingPaused: false,
  overlay: {
    position: 'bottom', mutedVisualAlerts: true, wallpaperUrl: '', publicMessage: '',
    appearance: { width: 560, textSize: 20, style: 'elegant' }
  },
  integration: {
    enabled: false, provider: 'Tako.id', webhookUrl: '', apiUrl: '',
    overlayUrl: '',
    webhookToken: '', webhookTokenConfigured: false, clearWebhookToken: false,
    overlayTokenConfigured: false, takoEventForwardingEnabled: true
  },
  alertMusic: { tracks: [], rules: [] },
  studioScene: { enabled: false, sources: [], animation: 'none', audioEnabled: false, videoVolume: 70 }
};

type Queryable = Pool | PoolClient;
type DbDate = Date | string | null;
type OtpTransaction = { accountId: string; subscriptionId: string; orderId: string };

function iso(value: DbDate): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function newId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

function mapAccount(row: { id: string; email: string; display_name?: string; created_at: DbDate; role: Account['role'] }): Account {
  return { id: row.id, name: row.display_name ?? '', email: row.email, createdAt: iso(row.created_at)!, role: row.role };
}

function mapSubscription(row: {
  id: string; account_id: string; plan_id: SubscriptionPlanId; status: Subscription['status'];
  starts_at: DbDate; expires_at: DbDate; created_at: DbDate;
}): Subscription {
  return {
    id: row.id, accountId: row.account_id, planId: row.plan_id, status: row.status,
    startsAt: iso(row.starts_at), expiresAt: iso(row.expires_at), createdAt: iso(row.created_at)!
  };
}

function mapGift(row: {
  id: string; gifter: string; gift: string; amount: number; timestamp: DbDate;
  state: Gift['state']; message: string; overlay_visible?: boolean;
  speech_state?: Gift['speechState']; speech_id?: string | null;
}): Gift {
  return {
    id: row.id, gifter: row.gifter, gift: row.gift, amount: Number(row.amount),
    timestamp: iso(row.timestamp)!, state: row.state, message: row.message,
    overlayVisible: row.overlay_visible ?? true, speechState: row.speech_state ?? 'played',
    ...(row.speech_id ? { speechId: row.speech_id } : {})
  };
}

function mapQueueItem(row: {
  id: string; gifter: string; gift: string; amount: number; time: string;
  state: QueueItem['state']; text: string;
}): QueueItem {
  return { ...row, amount: Number(row.amount) };
}

function mapStudioVideo(row: {
  id: string;
  name: string;
  content_type: StudioVideoClip['contentType'];
  size_bytes: number | string;
  created_at: DbDate;
}): StudioVideoClip {
  return {
    id: row.id,
    name: row.name,
    contentType: row.content_type,
    sizeBytes: Number(row.size_bytes),
    createdAt: iso(row.created_at)!
  };
}

function mapSettings(row: {
  voice: string; volume: number; speech_rate: number; incoming_paused: boolean;
  overlay_position: 'top' | 'bottom'; muted_visual_alerts: boolean; wallpaper_url: string;
  public_message: string; integration_enabled: boolean; integration_provider: string;
  integration_webhook_url: string; integration_api_url: string; integration_overlay_url: string;
  integration_api_key: string; integration_overlay_token_hash: string | null;
  tako_event_forwarding_enabled: boolean;
  overlay_appearance: CreatorSettings['overlay']['appearance'];
  alert_music: CreatorSettings['alertMusic'];
  studio_scene: CreatorSettings['studioScene'];
}): CreatorSettings {
  return {
    voice: row.voice,
    volume: Number(row.volume),
    speechRate: Number(row.speech_rate),
    incomingPaused: row.incoming_paused,
    overlay: {
      position: row.overlay_position,
      mutedVisualAlerts: row.muted_visual_alerts,
      wallpaperUrl: row.wallpaper_url,
      publicMessage: row.public_message,
      appearance: row.overlay_appearance
    },
    integration: {
      enabled: row.integration_enabled,
      provider: row.integration_provider,
      webhookUrl: row.integration_webhook_url,
      apiUrl: row.integration_api_url,
      overlayUrl: row.integration_overlay_url,
      webhookToken: '',
      webhookTokenConfigured: Boolean(row.integration_api_key),
      clearWebhookToken: false,
      overlayTokenConfigured: Boolean(row.integration_overlay_token_hash),
      takoEventForwardingEnabled: row.tako_event_forwarding_enabled
    },
    alertMusic: row.alert_music ?? { tracks: [], rules: [] },
    studioScene: row.studio_scene ?? defaultSettings.studioScene
  };
}

async function transaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let released = false;
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      client.release(rollbackError instanceof Error ? rollbackError : true);
      released = true;
      throw rollbackError;
    }
    throw error;
  } finally {
    if (!released) client.release();
  }
}

async function ensureSettings(db: Queryable, accountId: string): Promise<void> {
  await db.query(
    `INSERT INTO creator_settings
       (account_id, voice, volume, speech_rate, incoming_paused, overlay_position,
        muted_visual_alerts, wallpaper_url, public_message, integration_enabled,
        integration_provider, integration_webhook_url, integration_api_url, integration_overlay_url, integration_api_key,
        integration_overlay_token_hash,
        alert_music, overlay_appearance, studio_scene)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NULL, $16, $17, $18)
     ON CONFLICT (account_id) DO NOTHING`,
    [
      accountId, defaultSettings.voice, defaultSettings.volume, defaultSettings.speechRate,
      defaultSettings.incomingPaused, defaultSettings.overlay.position,
      defaultSettings.overlay.mutedVisualAlerts, defaultSettings.overlay.wallpaperUrl,
      defaultSettings.overlay.publicMessage, defaultSettings.integration!.enabled,
      defaultSettings.integration!.provider, defaultSettings.integration!.webhookUrl,
      defaultSettings.integration!.apiUrl, defaultSettings.integration!.overlayUrl,
      defaultSettings.integration!.webhookToken,
      JSON.stringify(defaultSettings.alertMusic), JSON.stringify(defaultSettings.overlay.appearance),
      JSON.stringify(defaultSettings.studioScene)
    ]
  );
}

async function fetchSettings(db: Queryable, accountId: string): Promise<CreatorSettings> {
  await ensureSettings(db, accountId);
  const result = await db.query(
    `SELECT voice, volume, speech_rate, incoming_paused, overlay_position,
            muted_visual_alerts, wallpaper_url, public_message, integration_enabled,
            integration_provider, integration_webhook_url, integration_api_url, integration_overlay_url, integration_api_key,
            integration_overlay_token_hash, alert_music, overlay_appearance, studio_scene,
            tako_event_forwarding_enabled
     FROM creator_settings WHERE account_id = $1`,
    [accountId]
  );
  return mapSettings(result.rows[0]);
}

async function saveSettings(db: Queryable, accountId: string, input: CreatorSettings): Promise<void> {
  const integration = input.integration ?? defaultSettings.integration!;
  const alertMusic = input.alertMusic ?? defaultSettings.alertMusic;
  const studioScene = input.studioScene ?? defaultSettings.studioScene;
  const overlayAppearance = input.overlay.appearance ?? defaultSettings.overlay.appearance;
  await db.query(
    `INSERT INTO creator_settings
       (account_id, voice, volume, speech_rate, incoming_paused, overlay_position,
        muted_visual_alerts, wallpaper_url, public_message, integration_enabled,
        integration_provider, integration_webhook_url, integration_api_url, integration_overlay_url, integration_api_key,
        alert_music, overlay_appearance, studio_scene, tako_event_forwarding_enabled,
        updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $18,
             CASE WHEN $17 THEN '' ELSE $14 END, $15, $16, $19, $20, now())
     ON CONFLICT (account_id) DO UPDATE SET
       voice = EXCLUDED.voice, volume = EXCLUDED.volume, speech_rate = EXCLUDED.speech_rate,
       incoming_paused = EXCLUDED.incoming_paused, overlay_position = EXCLUDED.overlay_position,
       muted_visual_alerts = EXCLUDED.muted_visual_alerts, wallpaper_url = EXCLUDED.wallpaper_url,
       public_message = EXCLUDED.public_message, integration_enabled = EXCLUDED.integration_enabled,
       integration_provider = EXCLUDED.integration_provider,
       integration_webhook_url = EXCLUDED.integration_webhook_url,
       integration_api_url = EXCLUDED.integration_api_url,
       integration_overlay_url = EXCLUDED.integration_overlay_url,
       integration_api_key = CASE
         WHEN $17 THEN ''
         WHEN $14 <> '' THEN $14
         ELSE creator_settings.integration_api_key
       END,
       alert_music = EXCLUDED.alert_music, overlay_appearance = EXCLUDED.overlay_appearance,
       studio_scene = EXCLUDED.studio_scene,
       tako_event_forwarding_enabled = EXCLUDED.tako_event_forwarding_enabled,
       updated_at = now()`,
    [
      accountId, input.voice, input.volume, input.speechRate, input.incomingPaused,
      input.overlay.position, input.overlay.mutedVisualAlerts, input.overlay.wallpaperUrl,
      input.overlay.publicMessage, integration.enabled, integration.provider,
      integration.webhookUrl, integration.apiUrl,
      integration.clearWebhookToken ? '' : integration.webhookToken,
      JSON.stringify(alertMusic), JSON.stringify(overlayAppearance), integration.clearWebhookToken,
      integration.overlayUrl, JSON.stringify(studioScene), integration.takoEventForwardingEnabled
    ]
  );
}

async function issueOtp(client: PoolClient, email: string, purpose: 'login' | 'registration') {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
  const previous = await client.query(
    'SELECT attempt_count, window_started_at FROM otp_records WHERE email = $1 FOR UPDATE',
    [email]
  );
  const previousRow = previous.rows[0] as { attempt_count: number; window_started_at: DbDate } | undefined;
  const windowStartedAt = previousRow ? Date.parse(iso(previousRow.window_started_at)!) : 0;
  const withinWindow = previousRow && Date.now() - windowStartedAt < 60_000;
  if (withinWindow && Number(previousRow.attempt_count) >= config.otpRateLimit) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many OTP requests. Try again later.');
  }

  const { code, delivery } = await deliverOtp(email);
  const attemptCount = withinWindow ? Number(previousRow.attempt_count) + 1 : 1;
  const nextWindowStart = withinWindow ? iso(previousRow.window_started_at) : new Date().toISOString();
  await client.query(
    `INSERT INTO otp_records (email, code_hash, expires_at, attempt_count, window_started_at, purpose)
     VALUES ($1, $2, now() + ($3 * interval '1 second'), $4, $5, $6)
     ON CONFLICT (email) DO UPDATE SET
       code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
       attempt_count = EXCLUDED.attempt_count, window_started_at = EXCLUDED.window_started_at,
       purpose = EXCLUDED.purpose, created_at = now()`,
    [email, createHash('sha256').update(code).digest('hex'), config.otpTtlSeconds, attemptCount, nextWindowStart, purpose]
  );
  return { expiresInSeconds: config.otpTtlSeconds, delivery };
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

function verifyNotification(payload: Record<string, string>, plan: SubscriptionPlan): void {
  if (Number(payload.gross_amount) !== plan.price) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid payment amount');
  }
  if (!config.midtransServerKey) {
    if (!isDevelopment || payload.signature_key !== 'development-signature') {
      throw new AppError(401, 'UNAUTHORIZED', 'Payment signature could not be verified');
    }
    return;
  }
  const expected = createHash('sha512')
    .update(`${payload.order_id}${payload.status_code}${payload.gross_amount}${config.midtransServerKey}`)
    .digest();
  const provided = Buffer.from(payload.signature_key ?? '', 'hex');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid payment signature');
  }
}

export function createPostgresServices(connectionString = config.databaseUrl, existingPool?: Pool): ServiceRegistry {
  if (!connectionString && !existingPool) throw new Error('DATABASE_URL is required for PostgreSQL services');
  const pool = existingPool ?? new Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000 });
  const developmentTransactions = new Map<string, OtpTransaction>();

  const services: ServiceRegistry = {
    auth: {
      register: async (name, email, password) => {
        const normalized = email.trim().toLowerCase();
        const passwordHash = await hashPassword(password);
        return transaction(pool, async (client) => {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [normalized]);
          const existing = await client.query('SELECT 1 FROM accounts WHERE email = $1', [normalized]);
          if (existing.rowCount) throw new AppError(409, 'CONFLICT', 'An account with this email already exists');
          await client.query('DELETE FROM pending_registrations WHERE expires_at <= now()');
          const result = await issueOtp(client, normalized, 'registration');
          await client.query(
            `INSERT INTO pending_registrations (email, display_name, password_hash, expires_at)
             VALUES ($1, $2, $3, now() + ($4 * interval '1 second'))
             ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name,
               password_hash = EXCLUDED.password_hash, expires_at = EXCLUDED.expires_at, created_at = now()`,
            [normalized, name.trim(), passwordHash, config.otpTtlSeconds]
          );
          return result;
        });
      },
      login: async (email, password) => {
        const normalized = email.trim().toLowerCase();
        const result = await transaction(pool, async (client) => {
          const accountResult = await client.query(
            `SELECT id, display_name, email, role, password_hash, email_verified_at,
                    password_failed_attempts, password_locked_until
             FROM accounts WHERE email = $1 FOR UPDATE`,
            [normalized]
          );
          const row = accountResult.rows[0] as {
            id: string; display_name: string; email: string; role: Account['role'];
            password_hash: string | null; email_verified_at: DbDate;
            password_failed_attempts: number; password_locked_until: DbDate;
          } | undefined;
          if (!row || !row.email_verified_at) return { kind: 'invalid' as const };
          if (row.password_locked_until && Date.parse(iso(row.password_locked_until)!) > Date.now()) {
            return { kind: 'rate_limited' as const };
          }
          if (!await verifyPassword(password, row.password_hash)) {
            const attempts = Number(row.password_failed_attempts) + 1;
            const locked = attempts >= 5;
            await client.query(
              `UPDATE accounts
               SET password_failed_attempts = $2,
                   password_locked_until = CASE WHEN $3 THEN now() + interval '15 minutes' ELSE NULL END
               WHERE id = $1`,
              [row.id, locked ? 5 : attempts, locked]
            );
            if (locked) return { kind: 'rate_limited' as const };
            return { kind: 'invalid' as const };
          }
          await client.query(
            'UPDATE accounts SET password_failed_attempts = 0, password_locked_until = NULL WHERE id = $1',
            [row.id]
          );
          const session = randomBytes(32).toString('base64url');
          await client.query(
            'INSERT INTO auth_sessions (token_hash, account_id) VALUES ($1, $2)',
            [createHash('sha256').update(session).digest('hex'), row.id]
          );
          return {
            kind: 'ok' as const,
            session,
            user: { id: row.id, name: row.display_name, email: row.email, role: row.role }
          };
        });
        if (result.kind === 'rate_limited') {
          throw new AppError(429, 'RATE_LIMITED', 'Too many failed login attempts. Try again later.');
        }
        if (result.kind === 'invalid') {
          throw new AppError(401, 'UNAUTHORIZED', 'Email or password is incorrect');
        }
        return { session: result.session, user: result.user };
      },
      requestOtp: async (email) => {
        const normalized = email.trim().toLowerCase();
        return transaction(pool, async (client) => {
          const pending = await client.query(
            'SELECT 1 FROM pending_registrations WHERE email = $1 AND expires_at > now()',
            [normalized]
          );
          return issueOtp(client, normalized, pending.rowCount ? 'registration' : 'login');
        });
      },
      verifyOtp: async (email, code) => transaction(pool, async (client) => {
        const normalized = email.trim().toLowerCase();
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [normalized]);
        const otp = await client.query(
          'SELECT code_hash, expires_at, purpose FROM otp_records WHERE email = $1 FOR UPDATE',
          [normalized]
        );
        const otpRow = otp.rows[0] as { code_hash: string; expires_at: DbDate; purpose: 'login' | 'registration' } | undefined;
        if (!otpRow || Date.parse(iso(otpRow.expires_at)!) < Date.now()) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
        }
        const expected = Buffer.from(otpRow.code_hash, 'hex');
        const provided = createHash('sha256').update(code).digest();
        if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
        }

        let account: Account;
        if (otpRow.purpose === 'registration') {
          const pendingResult = await client.query(
            `SELECT display_name, password_hash FROM pending_registrations
             WHERE email = $1 AND expires_at > now() FOR UPDATE`,
            [normalized]
          );
          const pending = pendingResult.rows[0] as { display_name: string; password_hash: string } | undefined;
          if (!pending) throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
          const role = normalized === config.superAdminEmail ? 'super_admin' : 'user';
          const accountResult = await client.query(
            `INSERT INTO accounts (id, display_name, email, password_hash, role, email_verified_at)
             VALUES ($1, $2, $3, $4, $5, now())
             RETURNING id, display_name, email, role, created_at`,
            [randomUUID(), pending.display_name, normalized, pending.password_hash, role]
          );
          account = mapAccount(accountResult.rows[0]);
          await client.query('DELETE FROM pending_registrations WHERE email = $1', [normalized]);
        } else {
          const accountResult = await client.query(
            `SELECT id, display_name, email, role, created_at FROM accounts WHERE email = $1`,
            [normalized]
          );
          if (!accountResult.rowCount) throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
          account = mapAccount(accountResult.rows[0]);
        }
        await client.query('DELETE FROM otp_records WHERE email = $1', [normalized]);
        const session = randomBytes(32).toString('base64url');
        await client.query(
          'INSERT INTO auth_sessions (token_hash, account_id) VALUES ($1, $2)',
          [createHash('sha256').update(session).digest('hex'), account.id]
        );
        return { session, user: { id: account.id, name: account.name, email: account.email, role: account.role } };
      }),
      authenticate: async (token) => {
        if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
        const result = await pool.query(
          `SELECT a.id, a.display_name, a.email, a.role FROM auth_sessions s
           JOIN accounts a ON a.id = s.account_id
           WHERE s.token_hash = $1`,
          [createHash('sha256').update(token).digest('hex')]
        );
        const account = result.rows[0] as { id: string; display_name: string; email: string; role: Account['role'] } | undefined;
        if (!account) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
        return { id: account.id, name: account.display_name, email: account.email, role: account.role };
      }
    },
    subscriptions: {
      select: async (account, planId) => {
        const plan = plans[planId];
        if (!plan.free) {
          const pending = await pool.query(
            `SELECT id, account_id, plan_id, status, starts_at, expires_at, created_at
             FROM subscriptions WHERE account_id = $1 AND plan_id = $2 AND status = 'pending'
             ORDER BY created_at DESC LIMIT 1`,
            [account.id, planId]
          );
          if (pending.rowCount) return { subscription: mapSubscription(pending.rows[0]), checkoutRequired: true };
        }
        if (plan.free) {
          const prior = await pool.query(
            'SELECT 1 FROM subscriptions WHERE account_id = $1 AND plan_id = $2 LIMIT 1',
            [account.id, planId]
          );
          if (prior.rowCount) throw new AppError(409, 'CONFLICT', 'Free trial has already been used for this account');
        }
        const now = new Date();
        const startsAt = plan.free ? now : null;
        const expiresAt = plan.free ? new Date(now.getTime() + 7 * 86400000) : null;
        try {
          const result = await pool.query(
            `INSERT INTO subscriptions (id, account_id, plan_id, status, starts_at, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, account_id, plan_id, status, starts_at, expires_at, created_at`,
            [randomUUID(), account.id, planId, plan.free ? 'active' : 'pending', startsAt, expiresAt]
          );
          const subscription = mapSubscription(result.rows[0]);
          return { subscription, checkoutRequired: !plan.free };
        } catch (error) {
          if (plan.free && typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
            throw new AppError(409, 'CONFLICT', 'Free trial has already been used for this account');
          }
          throw error;
        }
      },
      current: async (account) => {
        const result = await pool.query(
          `SELECT id, account_id, plan_id, status, starts_at, expires_at, created_at
           FROM subscriptions WHERE account_id = $1
           ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC, id DESC
           LIMIT 1`,
          [account.id]
        );
        if (!result.rowCount) return { subscriptionId: null, plan: null, status: 'none', startsAt: null, expiresAt: null };
        const subscription = mapSubscription(result.rows[0]);
        if (subscription.status === 'active' && subscription.expiresAt && Date.parse(subscription.expiresAt) <= Date.now()) {
          await pool.query("UPDATE subscriptions SET status = 'expired' WHERE id = $1", [subscription.id]);
          subscription.status = 'expired';
        }
        return {
          subscriptionId: subscription.id,
          plan: plans[subscription.planId],
          status: subscription.status,
          startsAt: subscription.startsAt,
          expiresAt: subscription.expiresAt
        };
      },
      checkout: async (account, subscriptionId) => {
        const result = await pool.query(
          `SELECT id, account_id, plan_id, status, starts_at, expires_at, created_at,
                  checkout_url, checkout_transaction_id, checkout_order_id
           FROM subscriptions WHERE id = $1 AND account_id = $2`,
          [subscriptionId, account.id]
        );
        if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Subscription was not found');
        const subscription = mapSubscription(result.rows[0]);
        if (subscription.status !== 'pending' || plans[subscription.planId].free) {
          throw new AppError(409, 'CONFLICT', 'Subscription is not awaiting payment');
        }
        const checkoutUrl = result.rows[0].checkout_url as string | null;
        const transactionId = result.rows[0].checkout_transaction_id as string | null;
        const existingOrderId = result.rows[0].checkout_order_id as string | null;
        if (checkoutUrl && transactionId && existingOrderId) {
          return { checkoutUrl, transactionId, orderId: existingOrderId };
        }
        const orderId = `setia-${randomUUID()}`;
        if (isDevelopment) {
          const newTransactionId = newId('txn');
          const localCheckoutUrl = `http://localhost:7071/api/payments/development-checkout/${newTransactionId}`;
          await pool.query(
            'UPDATE subscriptions SET checkout_url = $2, checkout_transaction_id = $3, checkout_order_id = $4 WHERE id = $1',
            [subscription.id, localCheckoutUrl, newTransactionId, orderId]
          );
          developmentTransactions.set(newTransactionId, { accountId: account.id, subscriptionId, orderId });
          return { checkoutUrl: localCheckoutUrl, transactionId: newTransactionId, orderId };
        }
        if (!config.midtransServerKey) throw new AppError(502, 'PAYMENT_FAILED', 'Payment provider is not configured');
        try {
          const endpoint = config.midtransIsProduction
            ? 'https://app.midtrans.com/snap/v1/transactions'
            : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              authorization: `Basic ${Buffer.from(`${config.midtransServerKey}:`).toString('base64')}`,
              'content-type': 'application/json',
              accept: 'application/json'
            },
            body: JSON.stringify({
              transaction_details: { order_id: orderId, gross_amount: plans[subscription.planId].price },
              customer_details: { email: account.email },
              item_details: [{ id: subscription.planId, name: plans[subscription.planId].name, price: plans[subscription.planId].price, quantity: 1 }]
            }),
            signal: AbortSignal.timeout(10_000)
          });
          const body = await response.json() as { token?: string; redirect_url?: string; error_messages?: string[] };
          if (!response.ok || !body.token || !body.redirect_url) {
            throw new Error(body.error_messages?.join(', ') || `Midtrans responded with ${response.status}`);
          }
          await pool.query(
            'UPDATE subscriptions SET checkout_url = $2, checkout_transaction_id = $3, checkout_order_id = $4 WHERE id = $1',
            [subscription.id, body.redirect_url, body.token, orderId]
          );
          return { checkoutUrl: body.redirect_url, transactionId: body.token, orderId };
        } catch (error) {
          console.error('Midtrans checkout request failed', error);
          throw new AppError(502, 'PAYMENT_FAILED', 'Could not create payment checkout');
        }
      },
      notify: async (payload) => {
        let accountId: string;
        let subscriptionId: string;
        if (isDevelopment) {
          const transaction = [...developmentTransactions.values()].find((item) => item.orderId === payload.order_id);
          if (!transaction) throw new AppError(400, 'BAD_REQUEST', 'Unknown payment order');
          ({ accountId, subscriptionId } = transaction);
        } else {
          const orderMatch = payload.order_id?.match(/^setia-([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?:-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$/i);
          if (!orderMatch) {
            throw new AppError(400, 'BAD_REQUEST', 'Unknown payment order');
          }
          subscriptionId = orderMatch[1];
          accountId = '';
        }

        await transaction(pool, async (client) => {
          const result = await client.query(
            `SELECT id, account_id, plan_id, status, starts_at, expires_at, created_at, checkout_order_id
             FROM subscriptions WHERE id = $1 ${accountId ? 'AND account_id = $2' : ''} FOR UPDATE`,
            accountId ? [subscriptionId, accountId] : [subscriptionId]
          );
          if (!result.rowCount) throw new AppError(400, 'BAD_REQUEST', 'Unknown payment order');
          const checkoutOrderId = result.rows[0].checkout_order_id as string | null;
          if (checkoutOrderId && checkoutOrderId !== payload.order_id) {
            throw new AppError(400, 'BAD_REQUEST', 'Payment order does not match the subscription');
          }
          const subscription = mapSubscription(result.rows[0]);
          const plan = plans[subscription.planId];
          verifyNotification(payload, plan);
          if (subscription.status === 'active') return;
          if (payload.transaction_status === 'settlement' || (payload.transaction_status === 'capture' && payload.fraud_status === 'accept')) {
            const now = new Date();
            await client.query(
              `UPDATE subscriptions SET status = 'active', starts_at = $2, expires_at = $3 WHERE id = $1`,
              [subscription.id, now, addMonths(now, plan.durationMonths)]
            );
          }
        });
      },
      listActive: async () => {
        const result = await pool.query(
          `SELECT a.id AS account_id, a.display_name, a.email, a.created_at AS account_created_at, a.role,
                  s.id, s.account_id AS subscription_account_id, s.plan_id, s.status,
                  s.starts_at, s.expires_at, s.created_at
           FROM subscriptions s JOIN accounts a ON a.id = s.account_id
           WHERE s.status = 'active' AND s.expires_at > now()
           ORDER BY s.expires_at ASC`
        );
        return {
          accounts: result.rows.map((row) => ({
            account: mapAccount({ id: row.account_id, display_name: row.display_name, email: row.email, created_at: row.account_created_at, role: row.role }),
            subscription: mapSubscription({
              id: row.id, account_id: row.subscription_account_id, plan_id: row.plan_id,
              status: row.status, starts_at: row.starts_at, expires_at: row.expires_at, created_at: row.created_at
            }),
            plan: plans[row.plan_id as SubscriptionPlanId]
          })),
          nextCursor: null
        };
      },
      extend: async (accountId, administrator, term, reason) => {
        if (administrator.role !== 'super_admin') throw new AppError(403, 'FORBIDDEN', 'Super-admin role is required');
        return transaction(pool, async (client) => {
          const result = await client.query(
            `SELECT id, account_id, plan_id, status, starts_at, expires_at, created_at
             FROM subscriptions WHERE account_id = $1 AND status = 'active'
             ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
            [accountId]
          );
          if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Active subscription was not found');
          const subscription = mapSubscription(result.rows[0]);
          const months = term === '1_month' ? 1 : term === '5_months' ? 5 : 12;
          const beforeExpiresAt = subscription.expiresAt;
          const base = beforeExpiresAt && Date.parse(beforeExpiresAt) > Date.now() ? new Date(beforeExpiresAt) : new Date();
          const afterExpiresAt = addMonths(base, months);
          const updated = await client.query(
            `UPDATE subscriptions SET expires_at = $2 WHERE id = $1
             RETURNING id, account_id, plan_id, status, starts_at, expires_at, created_at`,
            [subscription.id, afterExpiresAt]
          );
          const auditResult = await client.query(
            `INSERT INTO subscription_audits
               (id, account_id, administrator_id, reason, before_expires_at, after_expires_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, account_id, administrator_id, reason, before_expires_at, after_expires_at, created_at`,
            [randomUUID(), accountId, administrator.id, reason, beforeExpiresAt, afterExpiresAt]
          );
          const audit = auditResult.rows[0] as {
            id: string; account_id: string; administrator_id: string; reason: string;
            before_expires_at: DbDate; after_expires_at: DbDate; created_at: DbDate;
          };
          return {
            subscription: mapSubscription(updated.rows[0]),
            auditEntry: {
              id: audit.id, accountId: audit.account_id, administratorId: audit.administrator_id,
              reason: audit.reason, beforeExpiresAt: iso(audit.before_expires_at),
              afterExpiresAt: iso(audit.after_expires_at)!, createdAt: iso(audit.created_at)!
            } satisfies SubscriptionAuditEntry
          };
        });
      }
    },
    gifts: {
      today: async (accountId) => {
        const totals = await pool.query(
          `SELECT COALESCE(sum(amount), 0) AS total, count(*) AS gift_count
           FROM gifts WHERE account_id = $1 AND timestamp >= date_trunc('day', now())`,
          [accountId]
        );
        const result = await pool.query(
          `SELECT id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state FROM gifts
           WHERE account_id = $1 AND timestamp >= date_trunc('day', now())
           ORDER BY timestamp DESC, id DESC LIMIT 20`,
          [accountId]
        );
        return {
          total: Number(totals.rows[0].total),
          giftCount: Number(totals.rows[0].gift_count),
          gifts: result.rows.map(mapGift)
        };
      },
      history: async (accountId, limit, cursor) => {
        const result = await pool.query(
          `SELECT id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state FROM gifts
           WHERE account_id = $1
             AND ($2::text IS NULL OR (timestamp, id) < (
               SELECT timestamp, id FROM gifts WHERE id = $2 AND account_id = $1
             ))
           ORDER BY timestamp DESC, id DESC LIMIT $3`,
          [accountId, cursor ?? null, limit + 1]
        );
        const hasMore = result.rows.length > limit;
        const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
        return {
          gifts: rows.map(mapGift),
          nextCursor: hasMore ? rows[rows.length - 1].id as string : null
        };
      },
      receive: async (accountId, input) => transaction(pool, async (client) => {
        const timestamp = input.timestamp ? new Date(input.timestamp) : new Date();
        const gift = {
          id: newId('gift'),
          gifter: input.gifterName,
          gift: input.giftName ?? input.gift ?? input.formattedAmount ?? 'Gift',
          amount: input.amount,
          timestamp: timestamp.toISOString(),
          state: 'replay_available' as const,
          speechState: 'queued' as const,
          message: input.message,
          overlayVisible: true
        };
        await client.query(
          `INSERT INTO gifts (id, account_id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, 'queued')`,
          [gift.id, accountId, gift.gifter, gift.gift, gift.amount, timestamp, gift.state, gift.message]
        );
        await client.query(
          `INSERT INTO queue_items (id, account_id, gift_id, gifter, gift, amount, time, state, text)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued', $8)`,
          [newId('queue'), accountId, gift.id, gift.gifter, gift.gift, gift.amount, timestamp.toLocaleTimeString('en-GB'), gift.message]
        );
        return gift;
      }),
      archiveImport: async (accountId, input) => {
        const timestamp = new Date(input.timestamp);
        const gift: Gift = {
          id: newId('gift'),
          gifter: input.gifterName,
          gift: input.giftName,
          amount: input.amount,
          timestamp: timestamp.toISOString(),
          state: 'replay_available',
          speechState: 'played',
          message: input.message,
          overlayVisible: false
        };
        await pool.query(
          `INSERT INTO gifts (id, account_id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state)
           VALUES ($1, $2, $3, $4, $5, $6, 'replay_available', $7, false, 'played')`,
          [gift.id, accountId, gift.gifter, gift.gift, gift.amount, timestamp, gift.message]
        );
        return gift;
      },
      replay: async (accountId, id) => {
        const alert = await transaction(pool, async (client) => {
          const updated = await client.query(
            `UPDATE gifts SET overlay_visible = true, speech_state = 'queued'
             WHERE id = $1 AND account_id = $2
             RETURNING id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state`,
            [id, accountId]
          );
          if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Gift was not found');
          await client.query(
            `UPDATE queue_items SET state = 'queued', updated_at = now()
             WHERE gift_id = $1 AND account_id = $2`,
            [id, accountId]
          );
          await client.query(
            `INSERT INTO replay_metadata (gift_id, replay_count, last_replayed_at)
             VALUES ($1, 1, now())
             ON CONFLICT (gift_id) DO UPDATE SET
               replay_count = replay_metadata.replay_count + 1, last_replayed_at = now()`,
            [id]
          );
          return mapGift(updated.rows[0]);
        });
        return { alert };
      },
      setOverlayVisibility: async (accountId, id, visible) => transaction(pool, async (client) => {
        const updated = await client.query(
          `UPDATE gifts SET overlay_visible = $3
           WHERE id = $1 AND account_id = $2
           RETURNING id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state`,
          [id, accountId, visible]
        );
        if (!updated.rowCount) throw new AppError(404, 'NOT_FOUND', 'Gift was not found');
        if (visible) {
          await client.query(
            `INSERT INTO replay_metadata (gift_id, replay_count, last_replayed_at)
             VALUES ($1, 1, now())
             ON CONFLICT (gift_id) DO UPDATE SET
               replay_count = replay_metadata.replay_count + 1, last_replayed_at = now()`,
            [id]
          );
        }
        return mapGift(updated.rows[0]);
      })
    },
    queue: {
      list: async (accountId) => {
        const settings = await fetchSettings(pool, accountId);
        const result = await pool.query(
          `SELECT id, gifter, gift, amount, time, state, text FROM queue_items
           WHERE account_id = $1 ORDER BY created_at ASC, id ASC`,
          [accountId]
        );
        return { items: result.rows.map(mapQueueItem), paused: settings.incomingPaused };
      },
      update: async (accountId, id, action) => transaction(pool, async (client) => {
        await ensureSettings(client, accountId);
        if (action === 'pause' || action === 'resume') {
          await client.query(
            'UPDATE creator_settings SET incoming_paused = $2, updated_at = now() WHERE account_id = $1',
            [accountId, action === 'pause']
          );
          const queue = await client.query(
            `SELECT id, gifter, gift, amount, time, state, text FROM queue_items
             WHERE account_id = $1 ORDER BY created_at ASC, id ASC`,
            [accountId]
          );
          return { item: null, queue: queue.rows.map(mapQueueItem) };
        }
        const current = await client.query(
          `SELECT id, gifter, gift, amount, time, state, text FROM queue_items
           WHERE id = $1 AND account_id = $2`,
          [id, accountId]
        );
        if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Queue item was not found');
        const existing = mapQueueItem(current.rows[0]);
        let item = existing;
        if (action === 'repeat') {
          await client.query(
            `INSERT INTO queue_items (id, account_id, gifter, gift, amount, time, state, text)
             VALUES ($1, $2, $3, $4, $5, $6, 'queued', $7)`,
            [newId('queue'), accountId, existing.gifter, existing.gift, existing.amount, existing.time, existing.text]
          );
        } else if (action === 'mark_read') {
          const updated = await client.query(
            `UPDATE queue_items SET state = 'played', updated_at = now()
             WHERE id = $1 AND account_id = $2
             RETURNING id, gifter, gift, amount, time, state, text`,
            [id, accountId]
          );
          item = mapQueueItem(updated.rows[0]);
          await client.query(
            `UPDATE gifts SET speech_state = 'played'
             WHERE id = (SELECT gift_id FROM queue_items WHERE id = $1 AND account_id = $2)
               AND account_id = $2`,
            [id, accountId]
          );
        } else {
          await client.query('DELETE FROM queue_items WHERE id = $1 AND account_id = $2', [id, accountId]);
        }
        const queue = await client.query(
          `SELECT id, gifter, gift, amount, time, state, text FROM queue_items
           WHERE account_id = $1 ORDER BY created_at ASC, id ASC`,
          [accountId]
        );
        return { item, queue: queue.rows.map(mapQueueItem) };
      }),
      playToOverlay: async (accountId, id) => {
        const result = await pool.query(
          `SELECT id, gifter, gift, amount, text
           FROM queue_items WHERE id = $1 AND account_id = $2`,
          [id, accountId]
        );
        if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Queue item was not found');
        const item = result.rows[0] as { id: string; gifter: string; gift: string; amount: number; text: string };
        const event: Gift = {
          id: `queue-play:${randomUUID()}`,
          gifter: item.gifter,
          gift: item.gift,
          amount: Number(item.amount),
          timestamp: new Date().toISOString(),
          state: 'replay_available',
          speechState: 'queued',
          message: item.text,
          overlayVisible: true
        };
        await pool.query(
          `INSERT INTO overlay_manual_events (id, account_id, gifter, gift, amount, message)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [event.id, accountId, event.gifter, event.gift, event.amount, event.message]
        );
        await pool.query(
          `DELETE FROM overlay_manual_events
           WHERE account_id = $1 AND created_at < now() - interval '5 minutes'`,
          [accountId]
        );
        return event;
      },
      testToOverlay: async (accountId) => {
        const event: Gift = {
          id: `queue-test:${randomUUID()}`,
          gifter: 'Allert',
          gift: 'Test alert',
          amount: 0,
          timestamp: new Date().toISOString(),
          state: 'replay_available',
          speechState: 'queued',
          message: 'Alert percobaan',
          overlayVisible: true
        };
        await pool.query(
          `INSERT INTO overlay_manual_events (id, account_id, gifter, gift, amount, message)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [event.id, accountId, event.gifter, event.gift, event.amount, event.message]
        );
        await pool.query(
          `DELETE FROM overlay_manual_events
           WHERE account_id = $1 AND created_at < now() - interval '5 minutes'`,
          [accountId]
        );
        return event;
      }
    },
    settings: {
      get: async (accountId) => fetchSettings(pool, accountId),
      update: async (accountId, input) => {
        await saveSettings(pool, accountId, input);
        return fetchSettings(pool, accountId);
      },
      verifyTakoWebhookSignature: async (accountId, body, signature) => {
        if (!isUuidAccountId(accountId)) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako webhook signature');
        }
        const result = await pool.query<{ integration_enabled: boolean; integration_api_key: string }>(
          'SELECT integration_enabled, integration_api_key FROM creator_settings WHERE account_id = $1',
          [accountId]
        );
        const integration = result.rows[0];
        if (!integration?.integration_enabled || !integration.integration_api_key || !signature
          || !verifyTakoSignature(body, integration.integration_api_key, signature)) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako webhook signature');
        }
      },
      createTakoOverlayToken: async (accountId) => {
        const token = createTakoOverlayToken();
        await ensureSettings(pool, accountId);
        await pool.query(
          `UPDATE creator_settings
           SET integration_overlay_token_hash = $2, updated_at = now()
           WHERE account_id = $1`,
          [accountId, hashTakoOverlayToken(token)]
        );
        return token;
      },
      verifyTakoOverlayToken: async (accountId, token) => {
        const result = await pool.query<{ integration_overlay_token_hash: string | null }>(
          'SELECT integration_overlay_token_hash FROM creator_settings WHERE account_id = $1',
          [accountId]
        );
        if (!matchesTakoOverlayToken(result.rows[0]?.integration_overlay_token_hash, token)) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako overlay token');
        }
      }
    },
    audio: {
      upload: async (accountId, input) => {
        const data = Buffer.from(input.contentBase64, 'base64');
        if (!data.length || data.length > 8 * 1024 * 1024) {
          throw new AppError(400, 'BAD_REQUEST', 'Audio file must be smaller than 8 MB');
        }
        const id = randomUUID();
        await pool.query(
          `INSERT INTO creator_audio_tracks (id, account_id, name, content_type, audio_data)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, accountId, input.name, input.contentType, data]
        );
        return { id, name: input.name, source: 'upload', contentType: input.contentType };
      }
    },
    videos: {
      list: async (accountId) => {
        const result = await pool.query(
          `SELECT id, name, content_type, size_bytes, created_at
           FROM creator_video_clips
           WHERE account_id = $1
           ORDER BY created_at DESC, id DESC`,
          [accountId]
        );
        return result.rows.map(mapStudioVideo);
      },
      upload: async (accountId, input) => {
        const data = Buffer.from(input.contentBase64, 'base64');
        if (!data.length || data.length > maxStudioVideoBytes) {
          throw new AppError(413, 'BAD_REQUEST', 'Video harus berukuran maksimal 25 MB.');
        }
        return transaction(pool, async (client) => {
          await client.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
          const used = await client.query<{ used_bytes: number | string }>(
            'SELECT COALESCE(SUM(size_bytes), 0) AS used_bytes FROM creator_video_clips WHERE account_id = $1',
            [accountId]
          );
          if (Number(used.rows[0]?.used_bytes ?? 0) + data.length > maxAccountStudioVideoBytes) {
            throw new AppError(413, 'BAD_REQUEST', 'Penyimpanan video akun maksimal 100 MB. Hapus video lama sebelum mengunggah lagi.');
          }
          const id = randomUUID();
          const result = await client.query(
            `INSERT INTO creator_video_clips (id, account_id, name, content_type, size_bytes, video_data)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, name, content_type, size_bytes, created_at`,
            [id, accountId, input.name, input.contentType, data.length, data]
          );
          return mapStudioVideo(result.rows[0]);
        });
      },
      read: async (accountId, id) => {
        const result = await pool.query(
          `SELECT id, name, content_type, size_bytes, created_at, video_data
           FROM creator_video_clips
           WHERE id = $1 AND account_id = $2`,
          [id, accountId]
        );
        if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
        const row = result.rows[0] as {
          id: string; name: string; content_type: StudioVideoClip['contentType'];
          size_bytes: number | string; created_at: DbDate; video_data: Buffer;
        };
        return { clip: mapStudioVideo(row), data: row.video_data };
      },
      remove: async (accountId, id) => {
        const result = await pool.query(
          'DELETE FROM creator_video_clips WHERE id = $1 AND account_id = $2 RETURNING id',
          [id, accountId]
        );
        if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
      }
    },
    publicOverlay: {
      getToken: async (accountId) => {
        const token = randomBytes(32).toString('base64url');
        await pool.query(
          `INSERT INTO public_overlay_tokens (account_id, token) VALUES ($1, $2)
           ON CONFLICT (account_id) DO NOTHING`,
          [accountId, token]
        );
        const result = await pool.query('SELECT token FROM public_overlay_tokens WHERE account_id = $1', [accountId]);
        return result.rows[0].token as string;
      },
      getData: async (token) => {
        const tokenResult = await pool.query(
          'SELECT account_id FROM public_overlay_tokens WHERE token = $1',
          [token]
        );
        if (!tokenResult.rowCount) throw new AppError(404, 'NOT_FOUND', 'Public overlay link was not found');
        const accountId = tokenResult.rows[0].account_id as string;
        const settings = await fetchSettings(pool, accountId);
        const gifts = await pool.query(
          `SELECT id, gifter, gift, amount, timestamp, state, message, overlay_visible, speech_state, speech_id
           FROM (
             SELECT g.id || ':' || COALESCE(r.replay_count, 0)::text AS id,
                    g.id AS speech_id, g.gifter, g.gift, g.amount, g.timestamp, g.state,
                    g.message, g.overlay_visible, g.speech_state
             FROM gifts g
             LEFT JOIN replay_metadata r ON r.gift_id = g.id
             WHERE g.account_id = $1 AND g.overlay_visible = true
             UNION ALL
             SELECT id, NULL::text AS speech_id, gifter, gift, amount, created_at AS timestamp,
                    'replay_available'::text AS state, message, true AS overlay_visible,
                    'queued'::text AS speech_state
             FROM overlay_manual_events
             WHERE account_id = $1 AND created_at >= now() - interval '1 minute'
           ) overlay_alerts
           ORDER BY timestamp DESC, id DESC LIMIT 20`,
          [accountId]
        );
        return {
          gifts: gifts.rows.map(mapGift),
          wallpaperUrl: settings.overlay.wallpaperUrl,
          publicMessage: settings.overlay.publicMessage,
          overlay: settings.overlay,
          alertMusic: settings.alertMusic,
          studioScene: settings.studioScene,
          takoOverlayUrl: settings.studioScene.enabled
            && settings.studioScene.sources.some((source) => source.type === 'tako-alert' && source.enabled)
            ? settings.integration?.overlayUrl ?? ''
            : '',
          speech: {
            voice: settings.voice,
            rate: settings.speechRate,
            volume: settings.volume,
            paused: settings.incomingPaused
          }
        };
      },
      getStudioVideo: async (token, videoId) => {
        const tokenResult = await pool.query(
          'SELECT account_id FROM public_overlay_tokens WHERE token = $1',
          [token]
        );
        if (!tokenResult.rowCount) throw new AppError(404, 'NOT_FOUND', 'Public overlay link was not found');
        const accountId = tokenResult.rows[0].account_id as string;
        const settings = await fetchSettings(pool, accountId);
        const published = settings.studioScene.enabled
          && settings.studioScene.sources.some((source) =>
            source.type === 'video' && source.videoId === videoId && source.enabled
          );
        if (!published) throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
        const result = await pool.query<{ content_type: StudioVideoClip['contentType']; video_data: Buffer }>(
          'SELECT content_type, video_data FROM creator_video_clips WHERE id = $1 AND account_id = $2',
          [videoId, accountId]
        );
        if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
        return { contentType: result.rows[0].content_type, data: result.rows[0].video_data };
      },
      markGiftSpoken: async (token, giftId) => {
        const accountResult = await pool.query<{ account_id: string }>(
          'SELECT account_id FROM public_overlay_tokens WHERE token = $1',
          [token]
        );
        if (!accountResult.rowCount) throw new AppError(404, 'NOT_FOUND', 'Public overlay link was not found');
        const accountId = accountResult.rows[0].account_id;
        return transaction(pool, async (client) => {
          const updated = await client.query(
            `UPDATE gifts SET speech_state = 'played'
             WHERE id = $1 AND account_id = $2 AND speech_state IN ('queued', 'speaking')
             RETURNING id`,
            [giftId, accountId]
          );
          if (!updated.rowCount) return false;
          await client.query(
            `UPDATE queue_items SET state = 'played', updated_at = now()
             WHERE gift_id = $1 AND account_id = $2 AND state <> 'played'`,
            [giftId, accountId]
          );
          return true;
        });
      },
      getMusicTrack: async (token, trackId) => {
        const result = await pool.query(
          `SELECT t.content_type, t.audio_data
           FROM creator_audio_tracks t
           JOIN public_overlay_tokens o ON o.account_id = t.account_id
           WHERE o.token = $1 AND t.id = $2`,
          [token, trackId]
        );
        if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Audio track was not found');
        return { contentType: result.rows[0].content_type as string, data: result.rows[0].audio_data as Buffer };
      }
    },
    healthCheck: async () => {
      await pool.query('SELECT 1');
      return { database: true, storage: true };
    }
  };

  return services;
}
