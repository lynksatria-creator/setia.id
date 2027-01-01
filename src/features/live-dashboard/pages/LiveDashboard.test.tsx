import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import LiveDashboard from './LiveDashboard';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('loads plans for a guest without requiring authentication', async () => {
  render(<LiveDashboard initialPage="plans" />);

  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Choose your plan' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Free Trial' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Monthly' })).toBeDefined();
  });
});

test('offers sign-in and account creation when a guest opens the private overlay', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    error: { message: 'Authentication is required' }
  }), { status: 401 })));
  render(<LiveDashboard initialPage="overlay" />);

  await waitFor(() => {
    expect(screen.getByRole('link', { name: 'Masuk' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Buat akun' })).toBeDefined();
  });
});

test('offers a play icon for each queued alert and sends it to the overlay', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'creator@example.com', role: 'creator' as const };
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify(user));
  const requests: Array<{ path: string; method: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), window.location.origin).pathname;
    const method = init?.method ?? 'GET';
    requests.push({ path, method });
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/settings') {
      return new Response(JSON.stringify({ settings: {
        integration: {
          enabled: true,
          provider: 'Tako.id',
          overlayUrl: 'https://tako.id/overlay/alert?overlay_key=test-key'
        }
      } }));
    }
    if (path === '/api/live/gifts/today') {
      return new Response(JSON.stringify({ total: 10, giftCount: 1, gifts: [{
        id: 'gift-1', gifter: 'Overlay tester', gift: 'Rose', amount: 10,
        timestamp: '2026-12-29T16:00:00.000Z', state: 'replay_available', message: '', overlayVisible: true
      }] }));
    }
    if (path === '/api/live/queue') {
      return new Response(JSON.stringify({ items: [{
        id: 'queue-1', gifter: 'Overlay tester', gift: 'Rose', amount: 10,
        time: '23:00:00', state: 'queued', text: 'Thank you'
      }], paused: false }));
    }
    if (path === '/api/live/queue/queue-1/play') {
      return new Response(JSON.stringify({ gift: {
        id: 'queue-play:event-1', gifter: 'Overlay tester', gift: 'Rose', amount: 10,
        timestamp: '2026-12-29T16:00:00.000Z', state: 'replay_available', message: 'Thank you', overlayVisible: true
      } }));
    }
    if (path === '/api/live/queue/test-alert' && method === 'POST') {
      return new Response(JSON.stringify({ gift: {
        id: 'queue-test:event-1', gifter: 'Allert', gift: 'Test alert', amount: 0,
        timestamp: '2026-12-29T16:00:01.000Z', state: 'replay_available', message: 'Alert percobaan', overlayVisible: true
      } }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="dashboard" />);

  const playButton = await screen.findByRole('button', { name: 'Putar alert Overlay tester di overlay' });
  expect(screen.getByRole('heading', { name: 'Incoming queue' })).toBeDefined();
  expect(screen.getByText('Thank you')).toBeDefined();
  expect(screen.getAllByText('queued').length).toBeGreaterThan(0);
  expect((screen.getByTitle('Pratinjau overlay alert Tako') as HTMLIFrameElement).src)
    .toBe('https://tako.id/overlay/alert?overlay_key=test-key');
  expect((screen.getByTitle('Pratinjau Running Text Tako') as HTMLIFrameElement).src)
    .toBe('https://tako.id/c/Nengsyelfioktora/overlay/running-text');
  expect(screen.getByText(/Untuk menyinkronkan gift baru ke riwayat dan antrean Allert/)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Pause' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Resume' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDefined();
  playButton.click();
  await waitFor(() => {
    expect(requests).toContainEqual({ path: '/api/live/queue/queue-1/play', method: 'POST' });
    expect(screen.getByText('Alert Overlay tester dikirim ke overlay.')).toBeDefined();
  });
  screen.getByRole('button', { name: 'Tes' }).click();
  await waitFor(() => {
    expect(requests).toContainEqual({ path: '/api/live/queue/test-alert', method: 'POST' });
    expect(screen.getByText('Tes alert dikirim ke overlay tanpa menambah riwayat atau total gift.')).toBeDefined();
  });
});

test('shows automatic Tako sync guidance instead of manual archive entry', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify({
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.com',
    role: 'creator'
  }));
  const requests: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), window.location.origin).pathname;
    requests.push(path);
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/gifts/history') {
      return new Response(JSON.stringify({ gifts: [], nextCursor: null }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="history" />);

  expect(await screen.findByText(/Gift baru dari Tako masuk otomatis/)).toBeDefined();
  expect(screen.getByText(/Riwayat gift lama tidak dapat ditarik otomatis dari Tako/)).toBeDefined();
  expect(screen.queryByLabelText('Nama pengirim')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Tambah ke Gift Archive' })).toBeNull();
  expect(requests).not.toContain('/api/live/gifts/archive-import');
});

test('adds uploaded studio videos to a playback queue and automatically plays the next clip', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify({
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.com',
    role: 'creator'
  }));
  const settings = {
    voice: 'Indonesian Clara',
    volume: 75,
    speechRate: 1,
    incomingPaused: false,
    overlay: {
      position: 'bottom',
      mutedVisualAlerts: true,
      wallpaperUrl: '',
      publicMessage: '',
      appearance: { width: 560, textSize: 20, style: 'elegant' }
    },
    integration: { enabled: false, provider: 'Tako.id', webhookUrl: '', apiUrl: '', overlayUrl: '',
      webhookToken: '', webhookTokenConfigured: false, clearWebhookToken: false, overlayTokenConfigured: false },
    alertMusic: { tracks: [], rules: [] }
  };
  const settingsUpdates: Array<Record<string, unknown>> = [];
  const uploadedVideo = {
    id: '00000000-0000-4000-8000-000000000123',
    name: 'intro.mp4',
    contentType: 'video/mp4',
    sizeBytes: 5,
    createdAt: '2026-12-29T15:00:00.000Z'
  };
  const nextVideo = {
    id: '00000000-0000-4000-8000-000000000124',
    name: 'outro.webm',
    contentType: 'video/webm',
    sizeBytes: 7,
    createdAt: '2026-12-29T16:00:00.000Z'
  };
  const requests: Array<{ path: string; method: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), window.location.origin).pathname;
    const method = init?.method ?? 'GET';
    requests.push({ path, method });
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/settings') {
      if (init?.method === 'PUT') {
        const nextSettings = JSON.parse(String(init.body)) as Record<string, unknown>;
        settingsUpdates.push(nextSettings);
        return new Response(JSON.stringify({ settings: nextSettings }));
      }
      return new Response(JSON.stringify({ settings }));
    }
    if (path === '/api/live/studio/videos' && method === 'POST') {
      return new Response(JSON.stringify({ video: uploadedVideo }), { status: 201 });
    }
    if (path === '/api/live/studio/videos') return new Response(JSON.stringify({ videos: [nextVideo] }));
    if (path.startsWith('/api/live/studio/videos/') && method === 'GET') {
      return new Response(new Blob(['video'], { type: 'video/mp4' }));
    }
    if (path === `/api/live/studio/videos/${uploadedVideo.id}` && method === 'DELETE') {
      return new Response(JSON.stringify({ deleted: true }));
    }
    if (path === '/api/live/public/overlay-link') return new Response(JSON.stringify({ token: 'studio-overlay-token' }));
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));
  const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:studio-video');
  const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

  render(<LiveDashboard initialPage="studio" />);

  expect(await screen.findByRole('heading', { name: 'Studio kontrol' })).toBeDefined();
  fireEvent.click(screen.getByRole('switch', { name: 'Suara pembacaan alert aktif' }));
  await waitFor(() => {
    expect((screen.getByRole('switch', { name: 'Suara pembacaan alert aktif' }) as HTMLInputElement).checked).toBe(false);
  });
  expect(settingsUpdates.some((update) => update.incomingPaused === true)).toBe(true);

  fireEvent.change(screen.getByLabelText('Animasi pratinjau'), { target: { value: 'pulse' } });
  expect(document.querySelector('.live-shell')?.className).toContain('live-animation-pulse');
  fireEvent.change(screen.getByLabelText('Pilih video untuk diunggah'), {
    target: { files: [new File(['video'], 'intro.mp4', { type: 'video/mp4' })] }
  });
  expect(await screen.findByText('intro.mp4')).toBeDefined();
  const videoQueue = screen.getByRole('region', { name: 'Antrean video' });
  const queueItems = within(videoQueue).getAllByRole('listitem');
  expect(queueItems[0].textContent).toContain('intro.mp4');
  expect(queueItems[1].textContent).toContain('outro.webm');
  await waitFor(() => {
    expect(requests).toContainEqual({ path: '/api/live/studio/videos', method: 'POST' });
  });
  fireEvent.click(screen.getByRole('button', { name: 'Putar video intro.mp4' }));
  await waitFor(() => expect(createObjectUrl).toHaveBeenCalledOnce());
  expect(requests).toContainEqual({ path: `/api/live/studio/videos/${uploadedVideo.id}`, method: 'GET' });
  const playingVideo = document.querySelector('.studio-stage .studio-source-preview video');
  expect(playingVideo).not.toBeNull();
  fireEvent.ended(playingVideo as HTMLVideoElement);
  await waitFor(() => {
    expect(requests).toContainEqual({ path: `/api/live/studio/videos/${nextVideo.id}`, method: 'GET' });
    expect(createObjectUrl).toHaveBeenCalledTimes(2);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Alert Allert' }));
  expect(await screen.findByTitle('Pratinjau alert Allert')).toBeDefined();
  expect(screen.getByText(/hanya dipratinjau di dashboard/)).toBeDefined();
  fireEvent.click(screen.getByRole('switch', { name: 'Tampilkan scene di transparent overlay' }));
  fireEvent.click(screen.getByRole('button', { name: 'Running Text' }));
  await waitFor(() => {
    expect(settingsUpdates.some((update) => {
      const scene = update.studioScene as { enabled?: boolean; sources?: Array<{ type: string }> } | undefined;
      return scene?.enabled && scene.sources?.some((source) => source.type === 'running-text');
    })).toBe(true);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Hapus video intro.mp4' }));
  await waitFor(() => {
    expect(requests).toContainEqual({ path: `/api/live/studio/videos/${uploadedVideo.id}`, method: 'DELETE' });
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:studio-video');
  });
  await waitFor(() => expect(within(videoQueue).queryByText('intro.mp4')).toBeNull());
  createObjectUrl.mockRestore();
  revokeObjectUrl.mockRestore();
});

test('retries checkout for the pending subscription instead of only reloading plans', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify({
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.com',
    role: 'creator'
  }));
  let checkoutRequests = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({
        subscriptionId: 'subscription-123', plan: { id: 'monthly' }, status: 'pending',
        startsAt: null, expiresAt: null
      }));
    }
    if (path === '/api/live/payments/midtrans/checkout' && init?.method === 'POST') {
      checkoutRequests += 1;
      return new Response(JSON.stringify({
        error: { message: 'Could not create payment checkout' }
      }), { status: 502 });
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="plans" />);

  (await screen.findAllByRole('button', { name: 'Continue to payment' }))[0].click();
  const retryButton = await screen.findByRole('button', { name: 'Retry checkout' });
  retryButton.click();

  await waitFor(() => expect(checkoutRequests).toBe(2));
});

test('shows the account-specific webhook URL and masked Tako token setting', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'creator@example.com', role: 'user' };
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify(user));
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({
    width: 2400,
    height: 1200,
    close: vi.fn()
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn()
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
    callback(new Blob(['compressed'], { type: 'image/webp' }));
  });
  const audioContext = {
    currentTime: 0,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    createOscillator: vi.fn(() => ({
      type: 'sine' as OscillatorType,
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn()
    })),
    createGain: vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn()
    }))
  };
  vi.stubGlobal('AudioContext', vi.fn(function mockAudioContext() { return audioContext; }));
  let savedForwardingSetting: boolean | undefined;
  let savedAlertAppearance: { style: string; photoUrl?: string } | undefined;
  let savedNotificationSound: string | undefined;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/settings') {
      if (init?.method === 'PUT') {
        const updatedSettings = JSON.parse(String(init.body)) as {
          integration: { takoEventForwardingEnabled: boolean };
          overlay: { appearance: { style: string; photoUrl?: string } };
          alertMusic: { notificationSound?: string };
        };
        savedForwardingSetting = updatedSettings.integration.takoEventForwardingEnabled;
        savedAlertAppearance = updatedSettings.overlay.appearance;
        savedNotificationSound = updatedSettings.alertMusic.notificationSound;
        return new Response(JSON.stringify({ settings: updatedSettings }));
      }
      return new Response(JSON.stringify({ settings: {
        voice: 'Indonesian Clara',
        volume: 78,
        speechRate: 1,
        incomingPaused: true,
        overlay: {
          position: 'bottom', mutedVisualAlerts: true, wallpaperUrl: '', publicMessage: '',
          appearance: { width: 560, textSize: 20, style: 'elegant' }
        },
        integration: {
          enabled: true,
          provider: 'Tako.id',
          webhookUrl: '',
          apiUrl: 'https://tako.id/overlay/alert?overlay_key=test-key',
          overlayUrl: 'https://tako.id/overlay/alert?overlay_key=test-key',
          webhookToken: '',
          webhookTokenConfigured: true,
          clearWebhookToken: false,
          overlayTokenConfigured: false
        },
        alertMusic: { tracks: [], rules: [] }
      } }));
    }
    if (path === '/api/live/public/overlay-link') return new Response(JSON.stringify({ token: 'public-overlay-token' }));
    if (path === '/api/live/integrations/tako/overlay-token') {
      return new Response(JSON.stringify({ token: 'test-overlay-token-0123456789012345678901234567890123456789' }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="settings" />);

  await waitFor(() => {
    expect(screen.getByLabelText('Callback Secret Tako')).toBeDefined();
    expect(screen.getByLabelText('URL callback Allert Live')).toBeDefined();
    expect(screen.getByLabelText('Link overlay alert Tako')).toBeDefined();
    expect(screen.getByLabelText('Lebar kartu alert')).toBeDefined();
    expect(screen.getByLabelText('Ukuran teks alert')).toBeDefined();
    expect(screen.getByLabelText('Gaya kartu alert')).toBeDefined();
    expect(screen.getByLabelText('URL foto alert')).toBeDefined();
    expect(screen.getByLabelText('Unggah foto alert')).toBeDefined();
    expect(screen.getByLabelText('Bunyi notifikasi gift')).toBeDefined();
    expect(screen.getByRole('region', { name: 'Set up Live Stream Overlay' })).toBeDefined();
    expect(screen.getByLabelText('URL overlay Kontrol Overlay')).toBeDefined();
    expect(screen.getByLabelText('URL overlay Gacha')).toBeDefined();
  });
  expect(document.querySelector('.live-overlay-preview-frame .live-alert-style-elegant')).toBeTruthy();
  expect(screen.getByText(/Link overlay alert bukan koneksi gift/)).toBeDefined();
  expect(screen.getByRole('list').textContent).toContain('Pasang di Tako.');
  expect(screen.getByRole('link', { name: 'Buka panduan Custom HTML Tako ↗' }).getAttribute('href'))
    .toBe('https://help.tako.id/id/article/cara-membuat-overlay-kustom-lsezav/');
  expect(screen.getByText(/bukan riwayat lama atau feed semua gift terpisah dari Tako/)).toBeDefined();
  expect((screen.getByLabelText('Callback Secret Tako') as HTMLInputElement).placeholder).toContain('Callback Secret tersimpan');
  expect((screen.getByLabelText('URL callback Allert Live') as HTMLInputElement).value)
    .toBe(`${window.location.origin}/api/live/integrations/tako/webhook/00000000-0000-4000-8000-000000000001`);
  expect(screen.getByText(/Hadiah biasa yang masuk ke akun atau overlay Tako tidak otomatis masuk ke Allert/)).toBeDefined();
  const forwardingSwitch = screen.getByRole('switch', { name: 'Sinkronkan gift Tako ke Gift Archive dan antrean' });
  expect((forwardingSwitch as HTMLInputElement).checked).toBe(true);
  fireEvent.change(screen.getByLabelText('Gaya kartu alert'), { target: { value: 'aurora' } });
  fireEvent.change(screen.getByLabelText('Bunyi notifikasi gift'), { target: { value: 'crink-bell' } });
  fireEvent.click(screen.getByRole('button', { name: 'Coba bunyi' }));
  await waitFor(() => expect(audioContext.createOscillator).toHaveBeenCalledTimes(4));
  fireEvent.change(screen.getByLabelText('Unggah foto alert'), {
    target: { files: [new File([new Uint8Array(1024 * 1024 + 1)], 'creator.png')] }
  });
  await waitFor(() => {
    expect(document.querySelector('.live-overlay-preview-frame .live-alert-style-aurora')).toBeTruthy();
    expect(document.querySelector('.live-overlay-preview-frame .live-alert-photo')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('creator.png');
  });
  expect(screen.getByRole('link', { name: 'Buka overlay Tako ↗' }).getAttribute('href'))
    .toBe('https://tako.id/overlay/alert?overlay_key=test-key');
  const liveOverlayLinks = screen.getAllByRole('link', { name: 'Buka di Tako ↗' });
  expect(liveOverlayLinks).toHaveLength(14);
  expect(liveOverlayLinks[0].getAttribute('href'))
    .toBe('https://tako.id/c/Nengsyelfioktora/overlay-control');

  fireEvent.click(forwardingSwitch);
  expect((forwardingSwitch as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  await waitFor(() => {
    expect(savedForwardingSetting).toBe(false);
    expect(savedAlertAppearance?.style).toBe('aurora');
    expect(savedAlertAppearance?.photoUrl).toMatch(/^data:image\/webp;base64,/);
    expect(savedNotificationSound).toBe('crink-bell');
  });
  fireEvent.change(screen.getByLabelText('Unggah foto alert'), {
    target: { files: [new File(['small-photo'], 'creator-small.png', { type: 'image/png' })] }
  });
  await waitFor(() => {
    expect(screen.getByRole('status').textContent).toContain('creator-small.png');
    expect(document.querySelector('.live-overlay-preview-frame .live-alert-photo')?.getAttribute('src'))
      .toMatch(/^data:image\/png;base64,/);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Buat kode integrasi' }));
  const generatedCode = await screen.findByLabelText('Kode Custom HTML untuk Tako') as HTMLTextAreaElement;
  expect(generatedCode.value).toContain('{{gifterName}}');
  expect(generatedCode.value).toContain('{{message}}');
  expect(generatedCode.value).toContain('{{amount}}');
  expect(generatedCode.value).toContain('{{formattedAmount}}');
  expect(generatedCode.value).toContain('{{gifterPicture}}');
  expect(generatedCode.value).toContain('{{timestamp}}');
  expect(generatedCode.value).toContain('/api/live/integrations/tako/overlay-event/00000000-0000-4000-8000-000000000001');
  const generatedScript = generatedCode.value.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  expect(generatedScript).toBeTruthy();
  expect(() => new Function(generatedScript!)).not.toThrow();

  fireEvent.click(screen.getByRole('button', { name: 'Hapus link overlay Tako' }));
  await waitFor(() => {
    expect((screen.getByLabelText('Link overlay alert Tako') as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('link', { name: 'Buka overlay Tako ↗' })).toBeNull();
  });
});

test('shows only one alert card at a time on the overlay', async () => {
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'creator@example.com', role: 'creator' };
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify(user));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/settings') {
      return new Response(JSON.stringify({ settings: {
        voice: 'Indonesian Clara',
        volume: 78,
        speechRate: 1,
        incomingPaused: false,
        overlay: {
          position: 'bottom', mutedVisualAlerts: true, wallpaperUrl: '', publicMessage: '',
          appearance: { width: 560, textSize: 20, style: 'elegant' }
        },
        integration: { enabled: false, overlayUrl: '' },
        alertMusic: { tracks: [], rules: [] }
      } }));
    }
    if (path === '/api/live/public/overlay-link') return new Response(JSON.stringify({ token: 'public-overlay-token' }));
    if (path === '/api/live/public/overlay/public-overlay-token') {
      return new Response(JSON.stringify({
        gifts: [
          { id: 'queue-play:newest', gifter: 'Newest viewer', gift: 'Rose', amount: 10, timestamp: '2026-12-30T00:00:02.000Z', state: 'replay_available', message: '', overlayVisible: true },
          { id: 'queue-play:older', gifter: 'Older viewer', gift: 'Rose', amount: 10, timestamp: '2026-12-30T00:00:01.000Z', state: 'replay_available', message: '', overlayVisible: true }
        ],
        wallpaperUrl: '',
        publicMessage: '',
        overlay: { position: 'bottom', mutedVisualAlerts: true, appearance: { width: 560, textSize: 20, style: 'elegant' } },
        alertMusic: { tracks: [], rules: [] },
        studioScene: {
          enabled: true,
          sources: [
            { id: '00000000-0000-4000-8000-000000000101', type: 'video', videoId: '00000000-0000-4000-8000-000000000102', enabled: true },
            { id: '00000000-0000-4000-8000-000000000103', type: 'running-text', enabled: true },
            { id: '00000000-0000-4000-8000-000000000104', type: 'tako-alert', enabled: true }
          ],
          animation: 'fade',
          audioEnabled: false,
          videoVolume: 55,
          filters: { brightness: 100, contrast: 100, saturation: 100 }
        },
        takoOverlayUrl: 'https://tako.id/overlay/alert?overlay_key=test-key',
        speech: { voice: 'Indonesian Clara', rate: 1, volume: 78, paused: false }
      }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="overlay" />);

  await waitFor(() => {
    expect(screen.getAllByLabelText('Live gift alert')).toHaveLength(1);
    expect(screen.getAllByLabelText('Live gift alert')[0].textContent).toContain('Newest viewer');
    expect(screen.getAllByLabelText('Live gift alert')[0].textContent).not.toContain('Older viewer');
    expect(screen.getByLabelText('Scene Studio Allert').className).toContain('live-overlay-scene-fade');
    expect((document.querySelector('.live-overlay-scene video') as HTMLVideoElement).src)
      .toContain('/api/live/public/overlay/public-overlay-token/videos/00000000-0000-4000-8000-000000000102');
    expect(screen.getByTitle('Running Text di scene Studio')).toBeDefined();
    expect(screen.getByTitle('Alert Tako di scene Studio')).toBeDefined();
  });
});

test('renders an overlay test event as a preview instead of a fake gift amount', async () => {
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'creator@example.com', role: 'creator' };
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify(user));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/settings') {
      return new Response(JSON.stringify({ settings: {
        voice: 'Indonesian Clara',
        volume: 78,
        speechRate: 1,
        incomingPaused: false,
        overlay: {
          position: 'bottom', mutedVisualAlerts: true, wallpaperUrl: '', publicMessage: '',
          appearance: { width: 560, textSize: 20, style: 'elegant' }
        },
        integration: { enabled: false, overlayUrl: '' },
        alertMusic: { tracks: [], rules: [] }
      } }));
    }
    if (path === '/api/live/public/overlay-link') return new Response(JSON.stringify({ token: 'public-overlay-token' }));
    if (path === '/api/live/public/overlay/public-overlay-token') {
      return new Response(JSON.stringify({
        gifts: [{
          id: 'queue-test:event-1', gifter: 'Allert', gift: 'Test alert', amount: 0,
          timestamp: '2026-12-30T00:00:02.000Z', state: 'replay_available',
          message: 'Alert percobaan', overlayVisible: true
        }],
        wallpaperUrl: '',
        publicMessage: '',
        overlay: { position: 'bottom', mutedVisualAlerts: true, appearance: { width: 560, textSize: 20, style: 'elegant' } },
        alertMusic: { tracks: [], rules: [] },
        speech: { voice: 'Indonesian Clara', rate: 1, volume: 78, paused: false }
      }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="overlay" />);

  const testAlert = await screen.findByLabelText('Tes alert overlay');
  expect(testAlert.textContent).toContain('Alert overlay berhasil ditampilkan');
  expect(testAlert.textContent).toContain('Ini hanya pratinjau');
  expect(testAlert.textContent).not.toContain('0 Test alert');
});

test('tests the notification chime and speech, then reads new overlay messages', async () => {
  class MockUtterance {
    lang = '';
    rate = 1;
    volume = 1;
    voice: SpeechSynthesisVoice | null = null;
    onerror: (() => void) | null = null;
    onend: (() => void) | null = null;
    constructor(public text: string) {}
  }
  const speech = {
    speak: vi.fn(),
    cancel: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => [])
  };
  const oscillator = {
    type: 'sine',
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn()
  };
  const gain = {
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn()
  };
  const audio = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createOscillator: vi.fn(() => oscillator),
    createGain: vi.fn(() => gain),
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined)
  };
  const spokenRequests: string[] = [];
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  vi.stubGlobal('speechSynthesis', speech);
  vi.stubGlobal('AudioContext', vi.fn(function mockAudioContext() { return audio; }));

  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify({
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.com',
    role: 'creator'
  }));
  let gifts: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/settings') {
      return new Response(JSON.stringify({ settings: {
        voice: 'Indonesian Clara', volume: 78, speechRate: 1, incomingPaused: false,
        overlay: { position: 'bottom', mutedVisualAlerts: true, wallpaperUrl: '', publicMessage: '',
          appearance: { width: 560, textSize: 20, style: 'elegant' } },
        integration: { enabled: false, overlayUrl: '' },
        alertMusic: { tracks: [], rules: [] }
      } }));
    }
    if (path === '/api/live/public/overlay-link') return new Response(JSON.stringify({ token: 'audio-test-token' }));
    if (path === '/api/live/public/overlay/audio-test-token') {
      return new Response(JSON.stringify({
        gifts,
        wallpaperUrl: '',
        publicMessage: 'Terimakasih sudah menonton',
        overlay: { position: 'bottom', mutedVisualAlerts: true, appearance: {
          width: 560, textSize: 20, style: 'aurora', photoUrl: 'https://example.com/creator.png'
        } },
        alertMusic: { tracks: [], rules: [] },
        speech: { voice: 'Indonesian Clara', rate: 1, volume: 78, paused: false }
      }));
    }
    if (path === '/api/live/public/overlay/audio-test-token/gifts/incoming-gift-1/spoken') {
      spokenRequests.push(path);
      return new Response(JSON.stringify({ updated: true }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="overlay" />);
  expect(await screen.findByRole('button', { name: 'Tes suara' })).toBeDefined();
  expect(screen.getByText('Terimakasih sudah menonton')).toBeDefined();

  gifts = [{
    id: 'incoming-gift-1:0', speechId: 'incoming-gift-1', gifter: 'Penonton', gift: 'Rose', amount: 10,
    timestamp: '2026-12-30T07:00:00.000Z', state: 'replay_available', message: 'Semangat live!',
    overlayVisible: true
  }];
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 3100));
  });
  await waitFor(() => expect(speech.speak).toHaveBeenCalledWith(expect.objectContaining({
    text: 'Penonton mengirim Rose, senilai 10. Semangat live!'
  })));
  expect(audio.createOscillator).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Tes suara' }));
  await waitFor(() => expect(speech.speak).toHaveBeenCalledWith(expect.objectContaining({
    text: 'Tes suara Allert. Pembacaan pesan sudah aktif.'
  })));
  await waitFor(() => expect(audio.createOscillator).toHaveBeenCalledTimes(1));
  const overlayAlert = await screen.findByLabelText('Live gift alert');
  const thankYouMessage = screen.getByText('Terimakasih sudah menonton');
  expect(overlayAlert.classList.contains('live-alert-style-aurora')).toBe(true);
  expect(overlayAlert.querySelector('.live-alert-photo')?.getAttribute('src')).toBe('https://example.com/creator.png');
  expect(overlayAlert.compareDocumentPosition(thankYouMessage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const incomingUtterance = speech.speak.mock.calls
    .map(([utterance]) => utterance as MockUtterance)
    .find((utterance) => utterance.text.startsWith('Penonton mengirim'));
  expect(incomingUtterance?.onend).toBeTypeOf('function');
  act(() => incomingUtterance?.onend?.());
  await waitFor(() => expect(spokenRequests).toContain('/api/live/public/overlay/audio-test-token/gifts/incoming-gift-1/spoken'));
});

test('shows spoken state on gift history instead of the replay display state', async () => {
  window.localStorage.setItem('setia-live-session', 'session-token');
  window.localStorage.setItem('setia-live-user', JSON.stringify({
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.com',
    role: 'creator'
  }));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/subscriptions/current') {
      return new Response(JSON.stringify({ subscriptionId: null, plan: null, status: 'inactive', startsAt: null, expiresAt: null }));
    }
    if (path === '/api/live/gifts/history') {
      return new Response(JSON.stringify({ gifts: [
        { id: 'gift-queued', gifter: 'Waiting viewer', gift: 'Rose', amount: 5, timestamp: '2026-12-30T08:00:00.000Z', state: 'replay_available', speechState: 'queued', message: '', overlayVisible: true },
        { id: 'gift-played', gifter: 'Heard viewer', gift: 'Heart', amount: 10, timestamp: '2026-12-30T08:01:00.000Z', state: 'replay_available', speechState: 'played', message: '', overlayVisible: true }
      ], nextCursor: null }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  }));

  render(<LiveDashboard initialPage="history" />);

  expect(await screen.findByText('Belum dibacakan')).toBeDefined();
  expect(screen.getByText('Sudah dibacakan')).toBeDefined();
  expect(screen.getByRole('columnheader', { name: 'Speech' })).toBeDefined();
});
