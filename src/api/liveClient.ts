import type {
  AdminAccount,
  AlertMusicTrack,
  ApiClient,
  CreatorSettings,
  GiftRecord,
  Plan,
  PlanId,
  QueueAction,
  QueueItem,
  StudioVideoClip,
  StudioOverlayScene,
  Subscription,
  SubscriptionTerm,
  User
} from './types';

const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api/live';
const sessionKey = 'setia-live-session';
const defaultStudioScene: StudioOverlayScene = {
  enabled: false,
  sources: [],
  animation: 'none',
  audioEnabled: false,
  videoVolume: 70,
  filters: { brightness: 100, contrast: 100, saturation: 100 }
};

function normalizeStudioScene(scene?: Partial<StudioOverlayScene>): StudioOverlayScene {
  return {
    enabled: scene?.enabled ?? defaultStudioScene.enabled,
    sources: scene?.sources ?? defaultStudioScene.sources,
    animation: scene?.animation ?? defaultStudioScene.animation,
    audioEnabled: scene?.audioEnabled ?? defaultStudioScene.audioEnabled,
    videoVolume: scene?.videoVolume ?? defaultStudioScene.videoVolume,
    filters: {
      ...defaultStudioScene.filters,
      ...scene?.filters
    }
  };
}

export function getLiveOverlayWebhookUrl(accountId: string): string {
  return new URL(`${baseUrl}/integrations/tako/webhook/${encodeURIComponent(accountId)}`, window.location.origin).toString();
}

export function getTakoOverlayEventUrl(accountId: string): string {
  return new URL(`${baseUrl}/integrations/tako/overlay-event/${encodeURIComponent(accountId)}`, window.location.origin).toString();
}

function getAudioContentType(file: File): string {
  const supported = new Set(['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm']);
  if (supported.has(file.type)) return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    mp4: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    webm: 'audio/webm'
  };
  const contentType = extension ? byExtension[extension] : undefined;
  if (!contentType) throw new Error('Pilih audio MP3, M4A, AAC, WAV, OGG, atau WebM.');
  return contentType;
}

function getStudioVideoContentType(file: File): StudioVideoClip['contentType'] {
  if (file.type === 'video/mp4' || file.type === 'video/webm') return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'mp4') return 'video/mp4';
  if (extension === 'webm') return 'video/webm';
  throw new Error('Pilih video MP4 atau WebM.');
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('File tidak dapat dibaca.'));
        return;
      }
      resolve(reader.result.split(',')[1] ?? '');
    };
    reader.onerror = () => reject(new Error('File tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
}

const plans: Plan[] = [
  { id: 'free-trial', name: 'Free Trial', price: 0, durationLabel: '7 days', accessDescription: 'Activates immediately when selected' },
  { id: 'monthly', name: 'Monthly', price: 90000, durationLabel: '1 month', accessDescription: 'Activates after verified Midtrans payment' },
  { id: 'five-months', name: 'Five Months', price: 300000, durationLabel: '5 months', accessDescription: 'Activates after verified Midtrans payment' },
  { id: 'annual', name: 'Annual', price: 600000, durationLabel: '1 year', accessDescription: 'Activates after verified Midtrans payment' }
];

function backendPlanId(id: PlanId): 'free_trial' | 'monthly' | 'five_months' | 'annual' {
  return id === 'free-trial' ? 'free_trial' : id === 'five-months' ? 'five_months' : id;
}

function frontendPlanId(id: string): PlanId {
  return id === 'free_trial' ? 'free-trial' : id === 'five_months' ? 'five-months' : id as PlanId;
}

function getSession(): string | null {
  return window.localStorage.getItem(sessionKey);
}

function getStoredUser(): User | null {
  const raw = window.localStorage.getItem('setia-live-user');
  if (!raw) return null;
  const user = JSON.parse(raw) as { id: string; name?: string; email: string; role: 'user' | 'creator' | 'super_admin' };
  return mapUser(user);
}

function mapUser(user: { id: string; name?: string; email: string; role: 'user' | 'creator' | 'super_admin' }): User {
  return {
    id: user.id,
    name: user.name ?? '',
    email: user.email,
    role: user.role === 'super_admin' ? 'super_admin' : 'creator'
  };
}

function storeAuthSession(result: { session: string; user: { id: string; name?: string; email: string; role: 'user' | 'super_admin' } }) {
  const user = mapUser(result.user);
  window.localStorage.setItem(sessionKey, result.session);
  window.localStorage.setItem('setia-live-user', JSON.stringify(user));
  return { session: result.session, user };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = getSession();
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body) headers.set('content-type', 'application/json');
  if (session) headers.set('authorization', `Bearer ${session}`);
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.error?.message ?? `Request failed (${response.status})`;
    throw new Error(message);
  }
  return body as T;
}

async function requestBlob(path: string): Promise<Blob> {
  const headers = new Headers({ accept: 'video/mp4, video/webm' });
  const session = getSession();
  if (session) headers.set('authorization', `Bearer ${session}`);
  const response = await fetch(`${baseUrl}${path}`, { headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }
  return response.blob();
}

function mapGift(gift: {
  id: string;
  speechId?: string;
  gifter: string;
  gift: string;
  amount: number;
  timestamp: string;
  state: 'replay_available' | 'marked_read';
  speechState?: 'queued' | 'speaking' | 'played';
  message: string;
  overlayVisible?: boolean;
}): GiftRecord {
  return {
    ...gift,
    overlayVisible: gift.overlayVisible ?? true,
    speechState: gift.speechState ?? (gift.state === 'marked_read' ? 'played' : 'queued'),
    timestamp: new Date(gift.timestamp).toLocaleString('id-ID')
  };
}

export const liveClient: ApiClient = {
  health: () => request('/health'),
  getCurrentUser: async () => getStoredUser(),
  register: async (name, email, password) => request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password })
  }),
  login: async (email, password) => {
    const result = await request<{ session: string; user: { id: string; name?: string; email: string; role: 'user' | 'super_admin' } }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    return storeAuthSession(result);
  },
  requestOtp: async (email) => request('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyOtp: async (email, code) => {
    const result = await request<{ session: string; user: { id: string; name?: string; email: string; role: 'user' | 'super_admin' } }>('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code })
    });
    return storeAuthSession(result);
  },
  getPlans: async () => plans,
  selectPlan: async (planId) => {
    const result = await request<{ subscription: {
      id: string; accountId: string; planId: 'free_trial' | 'monthly' | 'five_months' | 'annual';
      status: 'pending' | 'active' | 'expired' | 'cancelled'; startsAt: string | null; expiresAt: string | null; createdAt: string;
    }; checkoutRequired: boolean }>('/subscriptions/select', {
      method: 'POST',
      body: JSON.stringify({ planId: backendPlanId(planId) })
    });
    const plan = plans.find((item) => item.id === frontendPlanId(result.subscription.planId))!;
    return {
      subscription: {
        id: result.subscription.id,
        plan,
        status: result.subscription.status,
        startsAt: result.subscription.startsAt,
        expiresAt: result.subscription.expiresAt
      },
      checkoutRequired: result.checkoutRequired
    };
  },
  createCheckout: (subscriptionId) => request<{ checkoutUrl: string; transactionId: string; orderId: string }>('/payments/midtrans/checkout', {
    method: 'POST',
    body: JSON.stringify({ subscriptionId })
  }),
  processPaymentNotification: (payload) => request('/payments/midtrans/notification', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  getCurrentSubscription: async () => {
    const result = await request<{ subscriptionId: string | null; plan: { id: string } | null; status: string; startsAt: string | null; expiresAt: string | null }>('/subscriptions/current');
    const plan = result.plan ? plans.find((item) => item.id === frontendPlanId(result.plan!.id)) : null;
    return {
      id: result.subscriptionId ?? 'current',
      plan: plan ?? plans[0],
      status: result.status === 'none' ? 'pending' : result.status as Subscription['status'],
      startsAt: result.startsAt,
      expiresAt: result.expiresAt
    };
  },
  getTodayGifts: async () => {
    const result = await request<{ total: number; giftCount: number; gifts: Parameters<typeof mapGift>[0][] }>('/gifts/today');
    return { total: result.total, giftCount: result.giftCount, gifts: result.gifts.map(mapGift) };
  },
  getGiftHistory: async (input) => {
    const params = new URLSearchParams();
    if (input?.limit) params.set('limit', String(input.limit));
    if (input?.cursor) params.set('cursor', input.cursor);
    const suffix = params.size ? `?${params}` : '';
    const result = await request<{ gifts: Parameters<typeof mapGift>[0][]; nextCursor: string | null }>(`/gifts/history${suffix}`);
    return { gifts: result.gifts.map(mapGift), nextCursor: result.nextCursor };
  },
  ingestOverlayEvent: (event) => request<{ gift: Parameters<typeof mapGift>[0] }>('/gifts/overlay-event', {
    method: 'POST',
    body: JSON.stringify(event)
  }).then((result) => ({ gift: mapGift(result.gift) })),
  getQueue: async () => {
    const result = await request<{ items: QueueItem[]; paused: boolean }>('/queue');
    return result;
  },
  updateQueue: async (id, action: QueueAction) => {
    const route = action === 'pause' || action === 'resume'
      ? '/queue'
      : `/queue/${encodeURIComponent(id)}`;
    const result = await request<{ item: QueueItem | null; queue: QueueItem[] }>(route, {
      method: 'PATCH',
      body: JSON.stringify({ action })
    });
    return result;
  },
  playQueueItem: (id) => request<{ gift: Parameters<typeof mapGift>[0] }>(
    `/queue/${encodeURIComponent(id)}/play`,
    { method: 'POST' }
  ).then((result) => mapGift(result.gift)),
  testAlertToOverlay: () => request<{ gift: Parameters<typeof mapGift>[0] }>(
    '/queue/test-alert',
    { method: 'POST' }
  ).then((result) => mapGift(result.gift)),
  uploadAlertMusic: async (file: File) => {
    if (file.size > 8 * 1024 * 1024) throw new Error('Ukuran audio maksimum 8 MB.');
    const contentType = getAudioContentType(file);
    const contentBase64 = await readFileAsBase64(file);
    const result = await request<{ track: AlertMusicTrack }>('/music/tracks', {
      method: 'POST',
      body: JSON.stringify({ name: file.name, contentType, contentBase64 })
    });
    return result.track;
  },
  getStudioVideos: async () => {
    const result = await request<{ videos: StudioVideoClip[] }>('/studio/videos');
    return result.videos;
  },
  uploadStudioVideo: async (file: File) => {
    if (file.size > 25 * 1024 * 1024) throw new Error('Ukuran video maksimum 25 MB.');
    const contentType = getStudioVideoContentType(file);
    const contentBase64 = await readFileAsBase64(file);
    const result = await request<{ video: StudioVideoClip }>('/studio/videos', {
      method: 'POST',
      body: JSON.stringify({ name: file.name, contentType, contentBase64 })
    });
    return result.video;
  },
  getStudioVideo: (id) => requestBlob(`/studio/videos/${encodeURIComponent(id)}`),
  deleteStudioVideo: async (id) => {
    await request<{ deleted: boolean }>(`/studio/videos/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  getSettings: async () => {
    const result = await request<{ settings: CreatorSettings }>('/settings');
    const settings = result.settings;
    return {
      ...settings,
      studioScene: normalizeStudioScene(settings.studioScene),
      integration: {
        enabled: settings.integration?.enabled ?? false,
        provider: settings.integration?.provider ?? 'Tako.id',
        webhookUrl: settings.integration?.webhookUrl ?? '',
        apiUrl: settings.integration?.apiUrl ?? '',
        overlayUrl: settings.integration?.overlayUrl ?? '',
        webhookToken: settings.integration?.webhookToken ?? '',
        webhookTokenConfigured: settings.integration?.webhookTokenConfigured ?? false,
        clearWebhookToken: false,
        overlayTokenConfigured: settings.integration?.overlayTokenConfigured ?? false,
        takoEventForwardingEnabled: settings.integration?.takoEventForwardingEnabled ?? true
      }
    };
  },
  createTakoOverlayToken: async () => {
    const result = await request<{ token: string }>('/integrations/tako/overlay-token', { method: 'POST' });
    return result.token;
  },
  updateSettings: (settings) => request<{ settings: CreatorSettings }>('/settings', {
    method: 'PUT',
    body: JSON.stringify(settings)
  }).then((result) => result.settings),
  getPublicOverlayLink: async () => {
    const result = await request<{ token: string }>('/public/overlay-link');
    const prefix = window.location.hostname.toLowerCase() === 'allert.auroramedia.online' ? '' : '/live';
    return `${window.location.origin}${prefix}/overlay?share=${encodeURIComponent(result.token)}`;
  },
  getPublicOverlayData: async (token) => {
    const result = await request<{
      gifts: Parameters<typeof mapGift>[0][];
      wallpaperUrl: string;
      publicMessage: string;
      overlay: CreatorSettings['overlay'];
      alertMusic?: CreatorSettings['alertMusic'];
      studioScene?: StudioOverlayScene;
      takoOverlayUrl?: string;
      speech?: { voice: string; rate: number; volume: number; paused: boolean };
    }>(`/public/overlay/${encodeURIComponent(token)}`);
    return {
      ...result,
      gifts: result.gifts.map(mapGift),
      alertMusic: result.alertMusic ?? { tracks: [], rules: [] },
      studioScene: normalizeStudioScene(result.studioScene),
      takoOverlayUrl: result.takoOverlayUrl ?? '',
      speech: result.speech ?? { voice: 'Indonesian Clara', rate: 1, volume: 78, paused: false }
    };
  },
  getPublicStudioVideoUrl: (token, videoId) => new URL(
    `${baseUrl}/public/overlay/${encodeURIComponent(token)}/videos/${encodeURIComponent(videoId)}`,
    window.location.origin
  ).toString(),
  markPublicOverlayGiftSpoken: (token, giftId) => request<{ updated: boolean }>(
    `/public/overlay/${encodeURIComponent(token)}/gifts/${encodeURIComponent(giftId)}/spoken`,
    { method: 'POST' }
  ),
  getPublicMusicUrl: (token, trackId) => new URL(
    `${baseUrl}/public/overlay/${encodeURIComponent(token)}/music/${encodeURIComponent(trackId)}`,
    window.location.origin
  ).toString(),
  replayGift: (id) => request<{ alert: Parameters<typeof mapGift>[0] }>(`/gifts/${encodeURIComponent(id)}/replay`, {
    method: 'POST'
  }).then((result) => mapGift(result.alert)),
  setGiftOverlayVisibility: (id, visible) => request<{ gift: Parameters<typeof mapGift>[0] }>(
    `/gifts/${encodeURIComponent(id)}/overlay`,
    { method: 'PATCH', body: JSON.stringify({ visible }) }
  ).then((result) => mapGift(result.gift)),
  getAdminAccounts: async (status = 'active') => {
    const result = await request<{ accounts: Array<{ account: { id: string; email: string }; subscription: { expiresAt: string }; plan: Plan }>; nextCursor: null }>(
      `/super-admin/accounts?status=${status}`
    );
    const accounts: AdminAccount[] = result.accounts.map((item) => ({
      id: item.account.id,
      email: item.account.email,
      plan: item.plan ? plans.find((plan) => plan.id === frontendPlanId(item.plan.id)) ?? item.plan : plans[0],
      status: 'active',
      expiresAt: item.subscription.expiresAt
    }));
    return { accounts, nextCursor: null };
  },
  extendAccount: async (id, input: { term: SubscriptionTerm; reason: string }) => {
    const term = input.term === '1-month' ? '1_month' : input.term === '5-months' ? '5_months' : '1_year';
    const result = await request<{
      subscription: { id: string; planId: string; status: Subscription['status']; startsAt: string | null; expiresAt: string | null };
      auditEntry: { id: string; accountId: string; administratorId: string; reason: string; beforeExpiresAt: string | null; afterExpiresAt: string; createdAt: string };
    }>(`/super-admin/accounts/${encodeURIComponent(id)}/extend`, {
      method: 'POST',
      body: JSON.stringify({ term, reason: input.reason })
    });
    const plan = plans.find((item) => item.id === frontendPlanId(result.subscription.planId)) ?? plans[0];
    return {
      subscription: { id: result.subscription.id, plan, status: result.subscription.status, startsAt: result.subscription.startsAt, expiresAt: result.subscription.expiresAt },
      auditEntry: {
        id: result.auditEntry.id,
        adminEmail: getStoredUser()?.email ?? '',
        accountId: result.auditEntry.accountId,
        reason: result.auditEntry.reason,
        term: input.term,
        recordedAt: result.auditEntry.createdAt,
        beforeExpiresAt: result.auditEntry.beforeExpiresAt,
        afterExpiresAt: result.auditEntry.afterExpiresAt
      }
    };
  }
};
