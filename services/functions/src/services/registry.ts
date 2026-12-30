import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors/AppError.js';
import { config, isDevelopment } from '../config.js';
import type { Account, CreatorSettings, Gift, QueueItem, SessionUser, StudioVideoClip, Subscription, SubscriptionAuditEntry, SubscriptionPlan, SubscriptionPlanId } from '../../../shared/types/entities.js';
import type { ServiceRegistry } from './interfaces.js';
import { deliverOtp } from './otpDelivery.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { createPostgresServices } from './postgresRegistry.js';
import {
  createTakoOverlayToken,
  hashTakoOverlayToken,
  verifyTakoOverlayToken as matchesTakoOverlayToken,
  verifyTakoSignature
} from './takoWebhook.js';

const plans: Record<SubscriptionPlanId, SubscriptionPlan> = {
  free_trial: { id: 'free_trial', name: 'Free Trial', price: 0, durationMonths: 0, free: true },
  monthly: { id: 'monthly', name: 'Monthly', price: 90000, durationMonths: 1, free: false },
  five_months: { id: 'five_months', name: 'Five Months', price: 300000, durationMonths: 5, free: false },
  annual: { id: 'annual', name: 'Annual', price: 600000, durationMonths: 12, free: false }
};
const accounts = new Map<string, Account>();
const tokens = new Map<string, SessionUser>();
const otpCodes = new Map<string, { code: string; expiresAt: number; count: number; windowStart: number; purpose: 'login' | 'registration' }>();
const pendingRegistrations = new Map<string, { name: string; passwordHash: string; expiresAt: number }>();
const passwordHashes = new Map<string, string>();
const passwordLoginFailures = new Map<string, { attempts: number; lockedUntil: number }>();
const subscriptions: Subscription[] = [];
const auditEntries: SubscriptionAuditEntry[] = [];
const notifications = new Set<string>();
const checkoutTransactions = new Map<string, { accountId: string; subscriptionId: string; orderId: string }>();
const checkoutLinks = new Map<string, { checkoutUrl: string; transactionId: string; orderId: string }>();
interface AccountData {
  settings: CreatorSettings;
  queueItems: QueueItem[];
  gifts: Gift[];
  overlayReplayCounts: Map<string, number>;
  manualOverlayEvents: Gift[];
  takoOverlayTokenHash: string | null;
  queueGiftIds: Map<string, string>;
}
const dataByAccount = new Map<string, AccountData>();
const publicOverlayTokens = new Map<string, string>();
const accountsByPublicOverlayToken = new Map<string, string>();
const audioTracks = new Map<string, { accountId: string; contentType: string; data: Buffer }>();
const studioVideos = new Map<string, { accountId: string; clip: StudioVideoClip; data: Buffer }>();
const maxStudioVideoBytes = 25 * 1024 * 1024;
const maxAccountStudioVideoBytes = 100 * 1024 * 1024;
function getAccountData(accountId: string): AccountData {
  let data = dataByAccount.get(accountId);
  if (!data) {
    data = {
      settings: {
        voice: 'Indonesian Clara',
        volume: 78,
        speechRate: 1,
        incomingPaused: false,
        overlay: {
          position: 'bottom', mutedVisualAlerts: true, wallpaperUrl: '', publicMessage: '',
          appearance: { width: 560, textSize: 20, style: 'elegant' }
        },
        integration: {
          enabled: false,
          provider: 'Tako.id',
          webhookUrl: '',
          apiUrl: '',
          overlayUrl: '',
          webhookToken: '',
          webhookTokenConfigured: false,
          clearWebhookToken: false,
          overlayTokenConfigured: false,
          takoEventForwardingEnabled: true
        },
        alertMusic: { tracks: [], rules: [] },
        studioScene: { enabled: false, sources: [], animation: 'none', audioEnabled: false, videoVolume: 70 }
      },
      queueItems: [],
      gifts: [],
      overlayReplayCounts: new Map(),
      manualOverlayEvents: [],
      takoOverlayTokenHash: null,
      queueGiftIds: new Map()
    };
    dataByAccount.set(accountId, data);
  }
  return data;
}

function publicSettings(settings: CreatorSettings, overlayTokenConfigured = false): CreatorSettings {
  const integration = settings.integration;
  return {
    ...settings,
    integration: integration ? {
      ...integration,
      webhookToken: '',
      webhookTokenConfigured: Boolean(integration.webhookToken),
      clearWebhookToken: false,
      overlayTokenConfigured
    } : undefined
  };
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}
function newId(prefix: string): string { return `${prefix}_${randomUUID()}`; }
function makeAccount(email: string, name: string): Account {
  const existing = [...accounts.values()].find((item) => item.email === email);
  if (existing) return existing;
  const account: Account = { id: newId('acct'), name, email, createdAt: new Date().toISOString(), role: email === config.superAdminEmail ? 'super_admin' : 'user' };
  accounts.set(account.id, account);
  return account;
}
function sessionUser(account: Account): SessionUser { return { id: account.id, name: account.name, email: account.email, role: account.role }; }
async function issueOtp(email: string, purpose: 'login' | 'registration') {
  const now = Date.now();
  const previous = otpCodes.get(email);
  if (previous && now - previous.windowStart < 60_000 && previous.count >= config.otpRateLimit) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many OTP requests. Try again later.');
  }
  const { code, delivery } = await deliverOtp(email);
  otpCodes.set(email, {
    code,
    expiresAt: now + config.otpTtlSeconds * 1000,
    count: previous && now - previous.windowStart < 60_000 ? previous.count + 1 : 1,
    windowStart: previous && now - previous.windowStart < 60_000 ? previous.windowStart : now,
    purpose
  });
  return { expiresInSeconds: config.otpTtlSeconds, delivery };
}
function requireAccountSubscription(accountId: string, subscriptionId: string): Subscription {
  const subscription = subscriptions.find((item) => item.id === subscriptionId && item.accountId === accountId);
  if (!subscription) throw new AppError(404, 'NOT_FOUND', 'Subscription was not found');
  return subscription;
}

export const services: ServiceRegistry = {
  auth: {
    register: async (name, email, password) => {
      const normalized = email.trim().toLowerCase();
      if ([...accounts.values()].some((item) => item.email === normalized)) {
        throw new AppError(409, 'CONFLICT', 'An account with this email already exists');
      }
      const passwordHash = await hashPassword(password);
      const result = await issueOtp(normalized, 'registration');
      pendingRegistrations.set(normalized, {
        name: name.trim(),
        passwordHash,
        expiresAt: Date.now() + config.otpTtlSeconds * 1000
      });
      return result;
    },
    login: async (email, password) => {
      const normalized = email.trim().toLowerCase();
      const account = [...accounts.values()].find((item) => item.email === normalized);
      const now = Date.now();
      const failures = passwordLoginFailures.get(normalized);
      if (failures && failures.lockedUntil > now) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many failed login attempts. Try again later.');
      }
      if (!account || !await verifyPassword(password, passwordHashes.get(account.id))) {
        const attempts = (failures?.attempts ?? 0) + 1;
        passwordLoginFailures.set(normalized, {
          attempts,
          lockedUntil: attempts >= 5 ? now + 15 * 60_000 : 0
        });
        if (attempts >= 5) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many failed login attempts. Try again later.');
        }
        throw new AppError(401, 'UNAUTHORIZED', 'Email or password is incorrect');
      }
      passwordLoginFailures.delete(normalized);
      const user = sessionUser(account);
      const session = randomBytes(32).toString('base64url');
      tokens.set(session, user);
      return { session, user };
    },
    requestOtp: async (email) => {
      const normalized = email.trim().toLowerCase();
      const purpose = pendingRegistrations.has(normalized) ? 'registration' : 'login';
      return issueOtp(normalized, purpose);
    },
    verifyOtp: async (email, code) => {
      const normalized = email.trim().toLowerCase();
      const entry = otpCodes.get(normalized);
      if (!entry || entry.expiresAt < Date.now() || entry.code !== code) throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
      let account: Account | undefined;
      if (entry.purpose === 'registration') {
        const pending = pendingRegistrations.get(normalized);
        if (!pending || pending.expiresAt < Date.now()) throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
        account = makeAccount(normalized, pending.name);
        passwordHashes.set(account.id, pending.passwordHash);
        pendingRegistrations.delete(normalized);
      } else {
        account = [...accounts.values()].find((item) => item.email === normalized);
        if (!account) throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired verification code');
      }
      otpCodes.delete(normalized);
      const user = sessionUser(account);
      const session = randomBytes(32).toString('base64url');
      tokens.set(session, user);
      return { session, user };
    },
    authenticate: async (token) => {
      const user = token ? tokens.get(token) : undefined;
      if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
      return user;
    }
  },
  subscriptions: {
    select: async (account, planId) => {
      const plan = plans[planId];
      const pending = subscriptions.find((item) => item.accountId === account.id && item.planId === planId && item.status === 'pending');
      if (pending) return { subscription: pending, checkoutRequired: true };
      if (plan.free && subscriptions.some((item) => item.accountId === account.id && item.planId === planId)) {
        throw new AppError(409, 'CONFLICT', 'Free trial has already been used for this account');
      }
      const now = new Date();
      const subscription: Subscription = {
        id: newId('sub'), accountId: account.id, planId, status: plan.free ? 'active' : 'pending',
        startsAt: plan.free ? now.toISOString() : null,
        expiresAt: plan.free ? addMonths(now, 0).toISOString() : null,
        createdAt: now.toISOString()
      };
      if (plan.free) subscription.expiresAt = new Date(now.getTime() + 7 * 86400000).toISOString();
      subscriptions.push(subscription);
      return { subscription, checkoutRequired: !plan.free };
    },
    current: async (account) => {
      const accountSubscriptions = subscriptions.filter((item) => item.accountId === account.id);
      const sub = accountSubscriptions
        .filter((item) => item.status === 'pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
        ?? accountSubscriptions.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (!sub) return { subscriptionId: null, plan: null, status: 'none', startsAt: null, expiresAt: null };
      if (sub.status === 'active' && sub.expiresAt && Date.parse(sub.expiresAt) <= Date.now()) sub.status = 'expired';
      return { subscriptionId: sub.id, plan: plans[sub.planId], status: sub.status, startsAt: sub.startsAt, expiresAt: sub.expiresAt };
    },
    checkout: async (account, subscriptionId) => {
      const sub = requireAccountSubscription(account.id, subscriptionId);
      if (sub.status !== 'pending' || plans[sub.planId].free) throw new AppError(409, 'CONFLICT', 'Subscription is not awaiting payment');
      const existingCheckout = checkoutLinks.get(sub.id);
      if (existingCheckout) return existingCheckout;
      const orderId = `setia-${randomUUID()}`;
      if (isDevelopment) {
        const transactionId = newId('txn');
        checkoutTransactions.set(transactionId, { accountId: account.id, subscriptionId: sub.id, orderId });
        const checkout = { checkoutUrl: `http://localhost:7071/api/payments/development-checkout/${transactionId}`, transactionId, orderId };
        checkoutLinks.set(sub.id, checkout);
        return checkout;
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
            transaction_details: { order_id: orderId, gross_amount: plans[sub.planId].price },
            customer_details: { email: account.email },
            item_details: [{ id: sub.planId, name: plans[sub.planId].name, price: plans[sub.planId].price, quantity: 1 }]
          }),
          signal: AbortSignal.timeout(10_000)
        });
        const result = await response.json() as { token?: string; redirect_url?: string; error_messages?: string[] };
        if (!response.ok || !result.token || !result.redirect_url) {
          throw new Error(result.error_messages?.join(', ') || `Midtrans responded with ${response.status}`);
        }
        checkoutTransactions.set(result.token, { accountId: account.id, subscriptionId: sub.id, orderId });
        const checkout = { checkoutUrl: result.redirect_url, transactionId: result.token, orderId };
        checkoutLinks.set(sub.id, checkout);
        return checkout;
      } catch (error) {
        console.error('Midtrans checkout request failed', error);
        throw new AppError(502, 'PAYMENT_FAILED', 'Could not create payment checkout');
      }
    },
    notify: async (payload) => {
      const transaction = [...checkoutTransactions.values()].find((item) => item.orderId === payload.order_id);
      if (!transaction) throw new AppError(400, 'BAD_REQUEST', 'Unknown payment order');
      const sub = requireAccountSubscription(transaction.accountId, transaction.subscriptionId);
      if (notifications.has(payload.order_id)) return;
      if (Number(payload.gross_amount) !== plans[sub.planId].price) throw new AppError(401, 'UNAUTHORIZED', 'Invalid payment amount');
      if (!config.midtransServerKey) {
        if (!isDevelopment) throw new AppError(401, 'UNAUTHORIZED', 'Payment signature could not be verified');
        if (payload.signature_key !== 'development-signature') throw new AppError(401, 'UNAUTHORIZED', 'Invalid payment signature');
      } else {
        const expected = createHash('sha512').update(`${payload.order_id}${payload.status_code}${payload.gross_amount}${config.midtransServerKey}`).digest();
        let provided: Buffer;
        try { provided = Buffer.from(payload.signature_key, 'hex'); } catch { throw new AppError(401, 'UNAUTHORIZED', 'Invalid payment signature'); }
        if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
          throw new AppError(401, 'UNAUTHORIZED', 'Invalid payment signature');
        }
      }
      if (payload.transaction_status === 'settlement' || (payload.transaction_status === 'capture' && payload.fraud_status === 'accept')) {
        const now = new Date();
        sub.status = 'active';
        sub.startsAt = now.toISOString();
        sub.expiresAt = addMonths(now, plans[sub.planId].durationMonths).toISOString();
        notifications.add(payload.order_id);
      }
    },
    listActive: async () => ({
      accounts: subscriptions.filter((sub) => sub.status === 'active' && !!sub.expiresAt && Date.parse(sub.expiresAt) > Date.now())
        .map((subscription) => ({ account: accounts.get(subscription.accountId)!, subscription, plan: plans[subscription.planId] }))
        .filter((item) => Boolean(item.account)),
      nextCursor: null
    }),
    extend: async (accountId, administrator, term, reason) => {
      if (administrator.role !== 'super_admin') throw new AppError(403, 'FORBIDDEN', 'Super-admin role is required');
      const account = accounts.get(accountId);
      if (!account) throw new AppError(404, 'NOT_FOUND', 'Account was not found');
      const sub = subscriptions.filter((item) => item.accountId === accountId && item.status === 'active').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (!sub) throw new AppError(404, 'NOT_FOUND', 'Active subscription was not found');
      const months = term === '1_month' ? 1 : term === '5_months' ? 5 : 12;
      const beforeExpiresAt = sub.expiresAt;
      const base = beforeExpiresAt && Date.parse(beforeExpiresAt) > Date.now() ? new Date(beforeExpiresAt) : new Date();
      const afterExpiresAt = addMonths(base, months).toISOString();
      sub.expiresAt = afterExpiresAt;
      const auditEntry: SubscriptionAuditEntry = { id: newId('audit'), accountId, administratorId: administrator.id, reason, beforeExpiresAt, afterExpiresAt, createdAt: new Date().toISOString() };
      auditEntries.push(auditEntry);
      return { subscription: sub, auditEntry };
    }
  },
  gifts: {
    today: async (accountId) => {
      const gifts = getAccountData(accountId).gifts;
      const today = new Date().toDateString();
      const todaysGifts = gifts.filter((gift) => new Date(gift.timestamp).toDateString() === today);
      return { total: todaysGifts.reduce((sum, gift) => sum + gift.amount, 0), giftCount: todaysGifts.length, gifts: todaysGifts.slice(-20).reverse() };
    },
    history: async (accountId, limit, cursor) => {
      const gifts = getAccountData(accountId).gifts;
      const start = cursor ? Math.max(0, gifts.findIndex((gift) => gift.id === cursor) + 1) : 0;
      const page = gifts.slice(start, start + limit).reverse();
      return { gifts: page, nextCursor: start + limit < gifts.length ? gifts[start + limit].id : null };
    },
    receive: async (accountId, input) => {
      const { gifts, queueItems } = getAccountData(accountId);
      const timestamp = input.timestamp ?? new Date().toISOString();
      const gift: Gift = {
        id: newId('gift'), gifter: input.gifterName,
        gift: input.giftName ?? input.gift ?? input.formattedAmount ?? 'Gift',
        amount: input.amount, timestamp, state: 'replay_available',
        speechState: 'queued', message: input.message, overlayVisible: true
      };
      gifts.push(gift);
      const queueItem = {
        id: newId('queue'), gifter: gift.gifter, gift: gift.gift, amount: gift.amount,
        time: new Date(timestamp).toLocaleTimeString('en-GB'),
        state: 'queued' as const, text: gift.message
      };
      queueItems.push(queueItem);
      getAccountData(accountId).queueGiftIds.set(queueItem.id, gift.id);
      return gift;
    },
    archiveImport: async (accountId, input) => {
      const { gifts } = getAccountData(accountId);
      const gift: Gift = {
        id: newId('gift'),
        gifter: input.gifterName,
        gift: input.giftName,
        amount: input.amount,
        timestamp: input.timestamp,
        state: 'replay_available',
        speechState: 'played',
        message: input.message,
        overlayVisible: false
      };
      gifts.push(gift);
      gifts.sort((left, right) => left.timestamp.localeCompare(right.timestamp) || left.id.localeCompare(right.id));
      return gift;
    },
    replay: async (accountId, id) => {
      const { gifts, overlayReplayCounts, queueItems, queueGiftIds } = getAccountData(accountId);
      const gift = gifts.find((item) => item.id === id);
      if (!gift) throw new AppError(404, 'NOT_FOUND', 'Gift was not found');
      gift.overlayVisible = true;
      gift.speechState = 'queued';
      for (const queueItem of queueItems) {
        if (queueGiftIds.get(queueItem.id) === id) queueItem.state = 'queued';
      }
      overlayReplayCounts.set(id, (overlayReplayCounts.get(id) ?? 0) + 1);
      return { alert: gift };
    },
    setOverlayVisibility: async (accountId, id, visible) => {
      const { gifts, overlayReplayCounts } = getAccountData(accountId);
      const gift = gifts.find((item) => item.id === id);
      if (!gift) throw new AppError(404, 'NOT_FOUND', 'Gift was not found');
      gift.overlayVisible = visible;
      if (visible) overlayReplayCounts.set(id, (overlayReplayCounts.get(id) ?? 0) + 1);
      return gift;
    }
  },
  queue: {
    list: async (accountId) => {
      const { queueItems, settings } = getAccountData(accountId);
      return { items: [...queueItems], paused: settings.incomingPaused };
    },
    update: async (accountId, id, action) => {
      const { queueItems, settings: currentSettings } = getAccountData(accountId);
      if (action === 'pause' || action === 'resume') {
        getAccountData(accountId).settings = { ...currentSettings, incomingPaused: action === 'pause' };
        return { item: null, queue: [...queueItems] };
      }
      const item = queueItems.find((entry) => entry.id === id);
      if (!item) throw new AppError(404, 'NOT_FOUND', 'Queue item was not found');
      if (action === 'skip') queueItems.splice(queueItems.indexOf(item), 1);
      if (action === 'repeat') queueItems.push({ ...item, id: newId('queue'), state: 'queued' });
      if (action === 'mark_read') {
        item.state = 'played';
        const giftId = getAccountData(accountId).queueGiftIds.get(item.id);
        const gift = getAccountData(accountId).gifts.find((entry) => entry.id === giftId);
        if (gift) gift.speechState = 'played';
      }
      return { item, queue: [...queueItems] };
    },
    playToOverlay: async (accountId, id) => {
      const data = getAccountData(accountId);
      const item = data.queueItems.find((entry) => entry.id === id);
      if (!item) throw new AppError(404, 'NOT_FOUND', 'Queue item was not found');
      const timestamp = new Date().toISOString();
      const event: Gift = {
        id: `queue-play:${randomUUID()}`,
        gifter: item.gifter,
        gift: item.gift,
        amount: item.amount,
        timestamp,
        state: 'replay_available',
        speechState: 'queued',
        message: item.text,
        overlayVisible: true
      };
      data.manualOverlayEvents.push(event);
      data.manualOverlayEvents = data.manualOverlayEvents.slice(-50);
      return event;
    },
    testToOverlay: async (accountId) => {
      const data = getAccountData(accountId);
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
      data.manualOverlayEvents.push(event);
      data.manualOverlayEvents = data.manualOverlayEvents.slice(-50);
      return event;
    }
  },
  settings: {
    get: async (accountId) => {
      const data = getAccountData(accountId);
      return publicSettings(data.settings, Boolean(data.takoOverlayTokenHash));
    },
    update: async (accountId, input) => {
      const accountData = getAccountData(accountId);
      const incoming = input.integration ?? accountData.settings.integration;
      const webhookToken = incoming?.clearWebhookToken
        ? ''
        : incoming?.webhookToken || accountData.settings.integration?.webhookToken || '';
      accountData.settings = {
        ...input,
        integration: incoming ? {
          ...incoming,
          webhookToken,
          webhookTokenConfigured: Boolean(webhookToken),
          clearWebhookToken: false
        } : undefined
      };
      return publicSettings(accountData.settings, Boolean(accountData.takoOverlayTokenHash));
    },
    verifyTakoWebhookSignature: async (accountId, body, signature) => {
      const integration = getAccountData(accountId).settings.integration;
      if (!integration?.enabled || !integration.webhookToken || !signature
        || !verifyTakoSignature(body, integration.webhookToken, signature)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako webhook signature');
      }
    },
    createTakoOverlayToken: async (accountId) => {
      const token = createTakoOverlayToken();
      getAccountData(accountId).takoOverlayTokenHash = hashTakoOverlayToken(token);
      return token;
    },
    verifyTakoOverlayToken: async (accountId, token) => {
      if (!matchesTakoOverlayToken(getAccountData(accountId).takoOverlayTokenHash, token)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid Tako overlay token');
      }
    }
  },
  audio: {
    upload: async (accountId, input) => {
      const data = Buffer.from(input.contentBase64, 'base64');
      if (!data.length || data.length > 8 * 1024 * 1024) throw new AppError(400, 'BAD_REQUEST', 'Audio file must be smaller than 8 MB');
      const id = randomUUID();
      audioTracks.set(id, { accountId, contentType: input.contentType, data });
      return { id, name: input.name, source: 'upload', contentType: input.contentType };
    }
  },
  videos: {
    list: async (accountId) => Array.from(studioVideos.values())
      .filter((video) => video.accountId === accountId)
      .map(({ clip }) => clip)
      .sort((first, second) => second.createdAt.localeCompare(first.createdAt)),
    upload: async (accountId, input) => {
      const data = Buffer.from(input.contentBase64, 'base64');
      if (!data.length || data.length > maxStudioVideoBytes) {
        throw new AppError(413, 'BAD_REQUEST', 'Video harus berukuran maksimal 25 MB.');
      }
      const usedBytes = Array.from(studioVideos.values())
        .filter((video) => video.accountId === accountId)
        .reduce((total, video) => total + video.clip.sizeBytes, 0);
      if (usedBytes + data.length > maxAccountStudioVideoBytes) {
        throw new AppError(413, 'BAD_REQUEST', 'Penyimpanan video akun maksimal 100 MB. Hapus video lama sebelum mengunggah lagi.');
      }
      const clip: StudioVideoClip = {
        id: randomUUID(),
        name: input.name,
        contentType: input.contentType,
        sizeBytes: data.length,
        createdAt: new Date().toISOString()
      };
      studioVideos.set(clip.id, { accountId, clip, data });
      return clip;
    },
    read: async (accountId, id) => {
      const video = studioVideos.get(id);
      if (!video || video.accountId !== accountId) throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
      return { clip: video.clip, data: video.data };
    },
    remove: async (accountId, id) => {
      const video = studioVideos.get(id);
      if (!video || video.accountId !== accountId) throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
      studioVideos.delete(id);
    }
  },
  publicOverlay: {
    getToken: async (accountId) => {
      let token = publicOverlayTokens.get(accountId);
      if (!token) {
        token = randomBytes(32).toString('base64url');
        publicOverlayTokens.set(accountId, token);
        accountsByPublicOverlayToken.set(token, accountId);
      }
      return token;
    },
    getData: async (token) => {
      const accountId = accountsByPublicOverlayToken.get(token);
      if (!accountId) throw new AppError(404, 'NOT_FOUND', 'Public overlay link was not found');
      const data = getAccountData(accountId);
      const recentManualEvents = data.manualOverlayEvents.filter(
        (event) => Date.now() - Date.parse(event.timestamp) <= 60_000
      );
      return {
        gifts: [
          ...[...data.gifts].filter((gift) => gift.overlayVisible)
            .map((gift) => ({
              ...gift,
              id: `${gift.id}:${data.overlayReplayCounts.get(gift.id) ?? 0}`,
              speechId: gift.id
            })),
          ...recentManualEvents
        ].sort((first, second) => second.timestamp.localeCompare(first.timestamp)).slice(0, 20),
        wallpaperUrl: data.settings.overlay.wallpaperUrl,
        publicMessage: data.settings.overlay.publicMessage,
        overlay: data.settings.overlay,
        alertMusic: data.settings.alertMusic,
        studioScene: data.settings.studioScene,
        takoOverlayUrl: data.settings.studioScene.enabled
          && data.settings.studioScene.sources.some((source) => source.type === 'tako-alert' && source.enabled)
          ? data.settings.integration?.overlayUrl ?? ''
          : '',
        speech: {
          voice: data.settings.voice,
          rate: data.settings.speechRate,
          volume: data.settings.volume,
          paused: data.settings.incomingPaused
        }
      };
    },
    markGiftSpoken: async (token, giftId) => {
      const accountId = accountsByPublicOverlayToken.get(token);
      if (!accountId) throw new AppError(404, 'NOT_FOUND', 'Public overlay link was not found');
      const data = getAccountData(accountId);
      const gift = data.gifts.find((item) => item.id === giftId);
      if (!gift || !['queued', 'speaking'].includes(gift.speechState)) return false;
      gift.speechState = 'played';
      for (const queueItem of data.queueItems) {
        if (data.queueGiftIds.get(queueItem.id) === giftId) queueItem.state = 'played';
      }
      return true;
    },
    getMusicTrack: async (token, trackId) => {
      const accountId = accountsByPublicOverlayToken.get(token);
      const track = audioTracks.get(trackId);
      if (!accountId || !track || track.accountId !== accountId) throw new AppError(404, 'NOT_FOUND', 'Audio track was not found');
      return { contentType: track.contentType, data: track.data };
    },
    getStudioVideo: async (token, videoId) => {
      const accountId = accountsByPublicOverlayToken.get(token);
      const studioVideo = studioVideos.get(videoId);
      const data = accountId ? getAccountData(accountId) : undefined;
      const published = data?.settings.studioScene.enabled
        && data.settings.studioScene.sources.some((source) =>
          source.type === 'video' && source.videoId === videoId && source.enabled
        );
      if (!accountId || !studioVideo || studioVideo.accountId !== accountId || !published) {
        throw new AppError(404, 'NOT_FOUND', 'Video tidak ditemukan.');
      }
      return { contentType: studioVideo.clip.contentType, data: studioVideo.data };
    }
  },
  healthCheck: async () => ({ database: isDevelopment, storage: isDevelopment })
};

let postgresServices: ServiceRegistry | undefined;

export function getServices(): ServiceRegistry {
  if (config.databaseUrl) {
    postgresServices ??= createPostgresServices(config.databaseUrl);
    return postgresServices;
  }
  if (!isDevelopment) throw new Error('DATABASE_URL is required in production');
  return services;
}
