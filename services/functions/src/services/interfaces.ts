import type {
  Account, AlertMusicTrack, CreatorSettings, Gift, QueueItem, SessionUser, StudioVideoClip, Subscription,
  SubscriptionAuditEntry, SubscriptionPlan, SubscriptionPlanId
} from '../../../shared/types/entities.js';

export interface AuthService {
  register(name: string, email: string, password: string): Promise<{ expiresInSeconds: number; delivery: 'email' | 'development-console' }>;
  login(email: string, password: string): Promise<{ session: string; user: SessionUser }>;
  requestOtp(email: string): Promise<{ expiresInSeconds: number; delivery: 'email' | 'development-console' }>;
  verifyOtp(email: string, code: string): Promise<{ session: string; user: SessionUser }>;
  authenticate(token: string | undefined): Promise<SessionUser>;
}

export interface SubscriptionService {
  select(account: SessionUser, planId: SubscriptionPlanId): Promise<{ subscription: Subscription; checkoutRequired: boolean }>;
  current(account: SessionUser): Promise<{ subscriptionId: string | null; plan: SubscriptionPlan | null; status: string; startsAt: string | null; expiresAt: string | null }>;
  checkout(account: SessionUser, subscriptionId: string): Promise<{ checkoutUrl: string; transactionId: string; orderId: string }>;
  notify(payload: Record<string, string>): Promise<void>;
  listActive(): Promise<{ accounts: Array<{ account: Account; subscription: Subscription; plan: SubscriptionPlan }>; nextCursor: null }>;
  extend(accountId: string, administrator: SessionUser, term: '1_month' | '5_months' | '1_year', reason: string): Promise<{ subscription: Subscription; auditEntry: SubscriptionAuditEntry }>;
}

export interface GiftService {
  today(accountId: string): Promise<{ total: number; giftCount: number; gifts: Gift[] }>;
  history(accountId: string, limit: number, cursor?: string): Promise<{ gifts: Gift[]; nextCursor: string | null }>;
  receive(accountId: string, input: { gifterName: string; giftName?: string; gift?: string; message: string; amount: number; formattedAmount?: string; gifterPicture?: string; timestamp?: string }): Promise<Gift>;
  archiveImport(accountId: string, input: { gifterName: string; giftName: string; message: string; amount: number; timestamp: string }): Promise<Gift>;
  replay(accountId: string, id: string): Promise<{ alert: Gift }>;
  setOverlayVisibility(accountId: string, id: string, visible: boolean): Promise<Gift>;
}

export interface QueueService {
  list(accountId: string): Promise<{ items: QueueItem[]; paused: boolean }>;
  update(accountId: string, id: string, action: 'pause' | 'resume' | 'repeat' | 'skip' | 'mark_read'): Promise<{ item: QueueItem | null; queue: QueueItem[] }>;
  playToOverlay(accountId: string, id: string): Promise<Gift>;
  testToOverlay(accountId: string): Promise<Gift>;
}

export interface SettingsService {
  get(accountId: string): Promise<CreatorSettings>;
  update(accountId: string, input: CreatorSettings): Promise<CreatorSettings>;
  verifyTakoWebhookSignature(accountId: string, body: string, signature: string | null): Promise<void>;
  createTakoOverlayToken(accountId: string): Promise<string>;
  verifyTakoOverlayToken(accountId: string, token: string): Promise<void>;
}

export interface PublicOverlayService {
  getToken(accountId: string): Promise<string>;
  getData(token: string): Promise<{
    gifts: Gift[];
    wallpaperUrl: string;
    publicMessage: string;
    overlay: CreatorSettings['overlay'];
    alertMusic: CreatorSettings['alertMusic'];
    studioScene: CreatorSettings['studioScene'];
    takoOverlayUrl: string;
    speech: { voice: string; rate: number; volume: number; paused: boolean };
  }>;
  markGiftSpoken(token: string, giftId: string): Promise<boolean>;
  getMusicTrack(token: string, trackId: string): Promise<{ contentType: string; data: Buffer }>;
  getStudioVideo(token: string, videoId: string): Promise<{ contentType: StudioVideoClip['contentType']; data: Buffer }>;
}

export interface AudioService {
  upload(accountId: string, input: { name: string; contentType: string; contentBase64: string }): Promise<AlertMusicTrack>;
}

export interface StudioVideoService {
  list(accountId: string): Promise<StudioVideoClip[]>;
  upload(accountId: string, input: { name: string; contentType: 'video/mp4' | 'video/webm'; contentBase64: string }): Promise<StudioVideoClip>;
  read(accountId: string, id: string): Promise<{ clip: StudioVideoClip; data: Buffer }>;
  remove(accountId: string, id: string): Promise<void>;
}

export interface ServiceRegistry {
  auth: AuthService;
  subscriptions: SubscriptionService;
  gifts: GiftService;
  queue: QueueService;
  settings: SettingsService;
  audio: AudioService;
  videos: StudioVideoService;
  publicOverlay: PublicOverlayService;
  healthCheck(): Promise<{ database: boolean; storage: boolean }>;
}
