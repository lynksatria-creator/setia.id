export interface Account {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  role: 'user' | 'super_admin';
}

export type SubscriptionPlanId = 'free_trial' | 'monthly' | 'five_months' | 'annual';
export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'cancelled';

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  price: number;
  durationMonths: number;
  free: boolean;
}

export interface Subscription {
  id: string;
  accountId: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface SubscriptionAuditEntry {
  id: string;
  accountId: string;
  administratorId: string;
  reason: string;
  beforeExpiresAt: string | null;
  afterExpiresAt: string;
  createdAt: string;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Account['role'];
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
    takoEventForwardingEnabled: boolean;
  };
  alertMusic: {
    notificationSound?: AlertNotificationSound;
    tracks: AlertMusicTrack[];
    rules: AlertMusicRule[];
  };
  studioScene: StudioOverlayScene;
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

export interface QueueItem {
  id: string;
  gifter: string;
  gift: string;
  amount: number;
  time: string;
  state: 'queued' | 'speaking' | 'played';
  text: string;
}

export interface Gift {
  id: string;
  speechId?: string;
  gifter: string;
  gift: string;
  amount: number;
  timestamp: string;
  state: 'replay_available' | 'marked_read';
  speechState: QueueItem['state'];
  message: string;
  overlayVisible: boolean;
}
