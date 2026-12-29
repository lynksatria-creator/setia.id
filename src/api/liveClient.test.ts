import { afterEach, expect, test, vi } from 'vitest';
import { api, getLiveOverlayWebhookUrl } from './index';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('builds an account-specific Tako webhook URL from the deployed same-origin API route', () => {
  expect(getLiveOverlayWebhookUrl('acct_123')).toBe(`${window.location.origin}/api/live/integrations/tako/webhook/acct_123`);
});

test('sends pause actions to the queue collection route', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ item: null, queue: [] })));
  vi.stubGlobal('fetch', fetchMock);

  await api.updateQueue('', 'pause');

  expect(fetchMock).toHaveBeenCalledWith('/api/live/queue', expect.objectContaining({
    method: 'PATCH',
    body: JSON.stringify({ action: 'pause' })
  }));
});

test('maps the current pending subscription id so checkout can resume it', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    subscriptionId: 'subscription-123',
    plan: { id: 'monthly' },
    status: 'pending',
    startsAt: null,
    expiresAt: null
  }))));

  await expect(api.getCurrentSubscription()).resolves.toMatchObject({
    id: 'subscription-123',
    plan: { id: 'monthly' },
    status: 'pending'
  });
});

test('updates whether a selected gift is visible on the public overlay', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    gift: {
      id: 'gift-123',
      gifter: 'Viewer',
      gift: 'Rose',
      amount: 10,
      timestamp: '2026-12-29T16:00:00.000Z',
      state: 'replay_available',
      message: '',
      overlayVisible: false
    }
  })));
  vi.stubGlobal('fetch', fetchMock);

  await expect(api.setGiftOverlayVisibility('gift-123', false)).resolves.toMatchObject({
    id: 'gift-123',
    overlayVisible: false
  });
  expect(fetchMock).toHaveBeenCalledWith('/api/live/gifts/gift-123/overlay', expect.objectContaining({
    method: 'PATCH',
    body: JSON.stringify({ visible: false })
  }));
});

test('plays a selected queue item on the public overlay', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    gift: {
      id: 'queue-play:event-1',
      gifter: 'Viewer',
      gift: 'Rose',
      amount: 10,
      timestamp: '2026-12-29T16:00:00.000Z',
      state: 'replay_available',
      message: 'Thanks',
      overlayVisible: true
    }
  })));
  vi.stubGlobal('fetch', fetchMock);

  await expect(api.playQueueItem('queue-123')).resolves.toMatchObject({
    id: 'queue-play:event-1',
    gifter: 'Viewer'
  });
  expect(fetchMock).toHaveBeenCalledWith('/api/live/queue/queue-123/play', expect.objectContaining({
    method: 'POST'
  }));
});
