import type {
  AdminAccount,
  ApiClient,
  CreatorSettings,
  GiftRecord,
  Plan,
  PlanId,
  QueueAction,
  QueueItem,
  Subscription,
  SubscriptionTerm,
  User
} from './types';

const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api/live';
const sessionKey = 'setia-live-session';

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
  return raw ? JSON.parse(raw) as User : null;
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

function mapGift(gift: {
  id: string;
  gifter: string;
  gift: string;
  amount: number;
  timestamp: string;
  state: 'replay_available' | 'marked_read';
  message: string;
}): GiftRecord {
  return {
    ...gift,
    timestamp: new Date(gift.timestamp).toLocaleString('id-ID'),
    speechState: gift.state === 'marked_read' ? 'played' : 'queued'
  };
}

export const liveClient: ApiClient = {
  health: () => request('/health'),
  getCurrentUser: async () => getStoredUser(),
  requestOtp: async (email) => request('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyOtp: async (email, code) => {
    const result = await request<{ session: string; user: User }>('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code })
    });
    window.localStorage.setItem(sessionKey, result.session);
    window.localStorage.setItem('setia-live-user', JSON.stringify(result.user));
    return result;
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
  createCheckout: (subscriptionId) => request('/payments/midtrans/checkout', {
    method: 'POST',
    body: JSON.stringify({ subscriptionId })
  }),
  processPaymentNotification: (payload) => request('/payments/midtrans/notification', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  getCurrentSubscription: async () => {
    const result = await request<{ plan: { id: string } | null; status: string; startsAt: string | null; expiresAt: string | null }>('/subscriptions/current');
    const plan = result.plan ? plans.find((item) => item.id === frontendPlanId(result.plan!.id)) : null;
    return {
      id: 'current',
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
    const result = await request<{ item: QueueItem | null; queue: QueueItem[] }>(`/queue/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ action })
    });
    return result;
  },
  getSettings: async () => {
    const result = await request<{ settings: CreatorSettings }>('/settings');
    const settings = result.settings;
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:7071/api';
    return {
      ...settings,
      integration: {
        enabled: settings.integration?.enabled ?? false,
        provider: settings.integration?.provider ?? 'Tako.id',
        webhookUrl: settings.integration?.webhookUrl || `${apiBase}/gifts/overlay-event`,
        apiUrl: settings.integration?.apiUrl ?? '',
        apiKey: settings.integration?.apiKey ?? ''
      }
    };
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
    }>(`/public/overlay/${encodeURIComponent(token)}`);
    return { ...result, gifts: result.gifts.map(mapGift) };
  },
  replayGift: (id) => request<{ alert: Parameters<typeof mapGift>[0] }>(`/gifts/${encodeURIComponent(id)}/replay`, {
    method: 'POST'
  }).then((result) => mapGift(result.alert)),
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
