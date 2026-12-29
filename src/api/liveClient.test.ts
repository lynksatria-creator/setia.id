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
