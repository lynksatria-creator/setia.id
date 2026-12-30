import { afterEach, expect, test, vi } from 'vitest';
import { api, getLiveOverlayWebhookUrl, getTakoOverlayEventUrl } from './index';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

test('builds an account-specific Tako webhook URL from the deployed same-origin API route', () => {
  expect(getLiveOverlayWebhookUrl('acct_123')).toBe(`${window.location.origin}/api/live/integrations/tako/webhook/acct_123`);
});

test('builds an account-specific Tako overlay event URL', () => {
  expect(getTakoOverlayEventUrl('acct_123')).toBe(`${window.location.origin}/api/live/integrations/tako/overlay-event/acct_123`);
});

test('builds a public video URL scoped to the account overlay token', () => {
  expect(api.getPublicStudioVideoUrl('overlay-token', 'video-123'))
    .toBe(`${window.location.origin}/api/live/public/overlay/overlay-token/videos/video-123`);
});

test('creates a dedicated Tako overlay token for the signed-in account', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: 'account-overlay-token' })));
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.setItem('setia-live-session', 'session-token');

  await expect(api.createTakoOverlayToken()).resolves.toBe('account-overlay-token');
  expect(fetchMock).toHaveBeenCalledWith('/api/live/integrations/tako/overlay-token', expect.objectContaining({
    method: 'POST',
    headers: expect.any(Headers)
  }));
});

test('marks a public overlay gift as spoken through its account share token', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ updated: true })));
  vi.stubGlobal('fetch', fetchMock);

  await expect(api.markPublicOverlayGiftSpoken('overlay-token', 'gift-123')).resolves.toEqual({ updated: true });
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/live/public/overlay/overlay-token/gifts/gift-123/spoken',
    expect.objectContaining({ method: 'POST' })
  );
});

test('maps published studio scene settings from public overlay data', async () => {
  const scene = {
    enabled: true,
    sources: [{ id: 'source-1', type: 'running-text', enabled: true }],
    animation: 'fade',
    audioEnabled: false,
    videoVolume: 45
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    gifts: [],
    wallpaperUrl: '',
    publicMessage: '',
    overlay: { position: 'bottom', mutedVisualAlerts: true },
    studioScene: scene,
    takoOverlayUrl: 'https://tako.id/overlay/alert?overlay_key=test'
  }))));

  await expect(api.getPublicOverlayData('overlay-token')).resolves.toMatchObject({
    studioScene: scene,
    takoOverlayUrl: 'https://tako.id/overlay/alert?overlay_key=test'
  });
});

test('preserves persisted speech status when mapping gift history', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    gifts: [{
      id: 'gift-123',
      gifter: 'Viewer',
      gift: 'Rose',
      amount: 10,
      timestamp: '2026-12-29T16:00:00.000Z',
      state: 'replay_available',
      speechState: 'played',
      message: 'Thank you'
    }],
    nextCursor: null
  }))));

  await expect(api.getGiftHistory()).resolves.toMatchObject({
    gifts: [{ id: 'gift-123', speechState: 'played' }]
  });
});

test('imports a historical Tako gift into the archive without exposing a queue action', async () => {
  const gift = {
    id: 'gift-archive-1',
    gifter: 'Tri',
    gift: 'Hadiah Tako',
    amount: 1000,
    timestamp: '2026-12-30T11:39:00.000Z',
    state: 'replay_available',
    speechState: 'played',
    message: 'Hallo semua',
    overlayVisible: false
  };
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ gift }), { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.setItem('setia-live-session', 'session-token');

  await expect(api.importGiftToArchive({
    gifterName: 'Tri',
    giftName: 'Hadiah Tako',
    amount: 1000,
    message: 'Hallo semua',
    timestamp: '2026-12-30T11:39:00.000Z'
  })).resolves.toMatchObject({ id: gift.id, overlayVisible: false, speechState: 'played' });
  expect(fetchMock).toHaveBeenCalledWith('/api/live/gifts/archive-import', expect.objectContaining({
    method: 'POST',
    headers: expect.any(Headers)
  }));
});

test('registers and signs in with a password while storing the authenticated creator session', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ expiresInSeconds: 600, delivery: 'email' })))
    .mockResolvedValueOnce(new Response(JSON.stringify({
      session: 'session-token',
      user: { id: 'account-1', name: 'Creator Name', email: 'creator@example.com', role: 'user' }
    })));
  vi.stubGlobal('fetch', fetchMock);

  await expect(api.register('Creator Name', 'creator@example.com', 'a-secure-password')).resolves.toEqual({
    expiresInSeconds: 600,
    delivery: 'email'
  });
  await expect(api.login('creator@example.com', 'a-secure-password')).resolves.toEqual({
    session: 'session-token',
    user: { id: 'account-1', name: 'Creator Name', email: 'creator@example.com', role: 'creator' }
  });

  expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/live/auth/register', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ name: 'Creator Name', email: 'creator@example.com', password: 'a-secure-password' })
  }));
  expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/live/auth/login', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ email: 'creator@example.com', password: 'a-secure-password' })
  }));
  expect(window.localStorage.getItem('setia-live-session')).toBe('session-token');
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

test('uploads, plays, and deletes a video through the authenticated studio API', async () => {
  const clip = {
    id: '00000000-0000-4000-8000-000000000123',
    name: 'intro.mp4',
    contentType: 'video/mp4',
    sizeBytes: 5,
    createdAt: '2026-12-29T16:00:00.000Z'
  };
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ video: clip }), { status: 201 }))
    .mockResolvedValueOnce(new Response(new Blob(['video'], { type: 'video/mp4' })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ deleted: true })));
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.setItem('setia-live-session', 'session-token');

  await expect(api.uploadStudioVideo(new File(['video'], 'intro.mp4', { type: 'video/mp4' })))
    .resolves.toEqual(clip);
  const uploadCall = fetchMock.mock.calls[0];
  const uploadOptions = uploadCall[1] as RequestInit;
  expect(uploadCall[0]).toBe('/api/live/studio/videos');
  expect(new Headers(uploadOptions.headers).get('authorization')).toBe('Bearer session-token');
  expect(JSON.parse(String(uploadOptions.body))).toEqual({
    name: 'intro.mp4',
    contentType: 'video/mp4',
    contentBase64: 'dmlkZW8='
  });

  await expect(api.getStudioVideo(clip.id)).resolves.toBeInstanceOf(Blob);
  expect(fetchMock.mock.calls[1][0]).toBe(`/api/live/studio/videos/${clip.id}`);
  expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('authorization')).toBe('Bearer session-token');
  await expect(api.deleteStudioVideo(clip.id)).resolves.toBeUndefined();
  expect(fetchMock.mock.calls[2][0]).toBe(`/api/live/studio/videos/${clip.id}`);
  expect(fetchMock.mock.calls[2][1]?.method).toBe('DELETE');
});
