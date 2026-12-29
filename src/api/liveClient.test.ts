import { afterEach, expect, test, vi } from 'vitest';
import { api, getLiveOverlayWebhookUrl } from './index';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('builds the overlay webhook URL from the deployed same-origin API route', () => {
  expect(getLiveOverlayWebhookUrl()).toBe(`${window.location.origin}/api/live/gifts/overlay-event`);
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
