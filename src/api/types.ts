export type SubscriptionStatus = 'active' | 'pending' | 'expired';
export type PlanId = 'free-trial' | 'monthly' | 'five-months' | 'annual';
export type SubscriptionTerm = '1-month' | '5-months' | '1-year';
export type QueueAction = 'pause' | 'resume' | 'skip' | 'repeat' | 'mark_read';

export interface AlertMusicTrack {
  id: string;
  name: string;
  source: 'upload' | 'youtube';
  url?: string;
  contentType?: string;
}

export interface AlertMusicRule {
  giftName: string;
  trackId: string;
}

export type AlertNotificationSound = 'classic' | 'double' | 'sparkle' | 'soft' | 'crink-bell' | 'off';

export interface StudioVideoClip {
  id: string;
  name: string;
  contentType: 'video/mp4' | 'video/webm';
  sizeBytes: number;
  createdAt: string;
}

export type StudioOverlaySource =
  | { id: string; type: 'video'; videoId: string; enabled: boolean }
  | { id: string; type: 'tako-alert' | 'running-text'; enabled: boolean };

export interface StudioOverlayScene {
  enabled: boolean;
  sources: StudioOverlaySource[];
  animation: 'none' | 'fade' | 'float' | 'pulse';
  audioEnabled: boolean;
  videoVolume: number;
  filters: {
    brightness: number;
    contrast: number;
    saturation: number;
  };
}

export interface OverlayAppearance {
  width: number;
  textSize: number;
  style: 'elegant' | 'glass' | 'rose' | 'light' | 'aurora';
  photoUrl?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'creator' | 'super_admin';
}

export interface Plan {
  id: PlanId;
  name: string;
  price: number;
  durationLabel: string;
  accessDescription: string;
}

export interface Subscription {
  id: string;
  plan: Plan;
  status: SubscriptionStatus;
  startsAt: string | null;
  expiresAt: string | null;
}

export interface GiftRecord {
  id: string;
  speechId?: string;
  gifter: string;
  gift: string;
  amount: number;
  timestamp: string;
  state: 'replay_available' | 'marked_read';
  speechState: 'queued' | 'speaking' | 'played';
  message: string;
  overlayVisible: boolean;
}

export interface QueueItem {
  id: string;
  gifter: string;
  gift: string;
  amount: number;
  time: string;
  state: 'queued' | 'speaking' | 'played';
  text: string;
}

export interface CreatorSettings {
  voice: string;
  volume: number;
  speechRate: number;
  incomingPaused: boolean;
  overlay: {
    position: 'top' | 'bottom';
    mutedVisualAlerts: boolean;
    wallpaperUrl: string;
    publicMessage: string;
    appearance: OverlayAppearance;
  };
  integration?: {
    enabled: boolean;
    provider: string;
    webhookUrl: string;
    apiUrl: string;
    overlayUrl: string;
    webhookToken: string;
    webhookTokenConfigured: boolean;
    clearWebhookToken: boolean;
    overlayTokenConfigured: boolean;
  };
  alertMusic: {
    notificationSound?: AlertNotificationSound;
    tracks: AlertMusicTrack[];
    rules: AlertMusicRule[];
  };
  studioScene: StudioOverlayScene;
}

export interface TodayGifts {
  total: number;
  giftCount: number;
  gifts: GiftRecord[];
}

export interface GiftHistory {
  gifts: GiftRecord[];
  nextCursor: string | null;
}

export interface AdminAccount {
  id: string;
  email: string;
  plan: Plan;
  status: 'active';
  expiresAt: string;
}

export interface AuditEntry {
  id: string;
  adminEmail: string;
  accountId: string;
  reason: string;
  term: SubscriptionTerm;
  recordedAt: string;
  beforeExpiresAt: string;
  afterExpiresAt: string;
}

export interface OverlayEvent {
  gifterName: string;
  message: string;
  amount: number;
  formattedAmount: string;
  gifterPicture?: string;
  timestamp: string;
}

export interface ApiClient {
  health(): Promise<{ status: string; services: Record<string, string> }>;
  getCurrentUser(): Promise<User | null>;
  register(name: string, email: string, password: string): Promise<{ expiresInSeconds: number; delivery: 'email' | 'development-console' }>;
  login(email: string, password: string): Promise<{ session: string; user: User }>;
  requestOtp(email: string): Promise<{ expiresInSeconds: number; delivery: 'email' | 'development-console' }>;
  verifyOtp(email: string, code: string): Promise<{ session: string; user: User }>;
  getPlans(): Promise<Plan[]>;
  selectPlan(planId: PlanId): Promise<{ subscription: Subscription; checkoutRequired: boolean }>;
  createCheckout(subscriptionId: string): Promise<{ checkoutUrl: string; transactionId: string; orderId: string }>;
  processPaymentNotification(payload: Record<string, unknown>): Promise<{ received: true }>;
  getCurrentSubscription(): Promise<Subscription>;
  getTodayGifts(): Promise<TodayGifts>;
  getGiftHistory(input?: { limit?: number; cursor?: string }): Promise<GiftHistory>;
  ingestOverlayEvent(event: OverlayEvent): Promise<{ gift: GiftRecord }>;
  getQueue(): Promise<{ items: QueueItem[]; paused: boolean }>;
  updateQueue(id: string, action: QueueAction): Promise<{ item: QueueItem | null; queue: QueueItem[] }>;
  playQueueItem(id: string): Promise<GiftRecord>;
  testAlertToOverlay(): Promise<GiftRecord>;
  getSettings(): Promise<CreatorSettings>;
  createTakoOverlayToken(): Promise<string>;
  uploadAlertMusic(file: File): Promise<AlertMusicTrack>;
  getStudioVideos(): Promise<StudioVideoClip[]>;
  uploadStudioVideo(file: File): Promise<StudioVideoClip>;
  getStudioVideo(id: string): Promise<Blob>;
  deleteStudioVideo(id: string): Promise<void>;
  updateSettings(settings: CreatorSettings): Promise<CreatorSettings>;
  getPublicOverlayLink(): Promise<string>;
  getPublicOverlayData(token: string): Promise<{
    gifts: GiftRecord[];
    wallpaperUrl: string;
    publicMessage: string;
    overlay: CreatorSettings['overlay'];
    alertMusic: CreatorSettings['alertMusic'];
    studioScene: StudioOverlayScene;
    takoOverlayUrl: string;
    speech: { voice: string; rate: number; volume: number; paused: boolean };
  }>;
  getPublicStudioVideoUrl(token: string, videoId: string): string;
  markPublicOverlayGiftSpoken(token: string, giftId: string): Promise<{ updated: boolean }>;
  getPublicMusicUrl(token: string, trackId: string): string;
  replayGift(id: string): Promise<GiftRecord>;
  setGiftOverlayVisibility(id: string, visible: boolean): Promise<GiftRecord>;
  getAdminAccounts(status?: 'active'): Promise<{ accounts: AdminAccount[]; nextCursor: string | null }>;
  extendAccount(id: string, input: { term: SubscriptionTerm; reason: string }): Promise<{ subscription: Subscription; auditEntry: AuditEntry }>;
}
