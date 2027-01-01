import { expect, test } from 'vitest';
import { settingsSchema, studioOverlaySceneSchema, studioVideoUploadSchema, takoPaymentCallbackSchema } from '../../shared/schemas/validation.js';

const settings = {
  voice: 'Indonesian Clara',
  volume: 78,
  speechRate: 1,
  incomingPaused: false,
  overlay: { position: 'bottom', mutedVisualAlerts: true },
  integration: { enabled: false }
};

test('accepts secure Tako alert overlay links', () => {
  expect(settingsSchema.safeParse({
    ...settings,
    integration: {
      ...settings.integration,
      overlayUrl: 'https://tako.id/overlay/alert?overlay_key=test-key'
    }
  }).success).toBe(true);
});

test('enables Tako event forwarding by default and allows disabling it', () => {
  const defaultSettings = settingsSchema.parse(settings);
  expect(defaultSettings.integration?.takoEventForwardingEnabled).toBe(true);
  expect(defaultSettings.alertMusic.notificationSound).toBe('classic');

  const disabledSettings = settingsSchema.parse({
    ...settings,
    integration: { ...settings.integration, takoEventForwardingEnabled: false }
  });
  expect(disabledSettings.integration?.takoEventForwardingEnabled).toBe(false);
});

test('accepts aurora alert styling with secure photo URLs or uploaded image data', () => {
  const imageData = `data:image/png;base64,${Buffer.from('image').toString('base64')}`;
  const maxSizedImageData = `data:image/webp;base64,${Buffer.alloc(1024 * 1024).toString('base64')}`;
  const withUploadedPhoto = settingsSchema.safeParse({
    ...settings,
    overlay: {
      ...settings.overlay,
      appearance: { width: 560, textSize: 20, style: 'aurora', photoUrl: imageData }
    }
  });
  const withRemotePhoto = settingsSchema.safeParse({
    ...settings,
    overlay: {
      ...settings.overlay,
      appearance: { width: 560, textSize: 20, style: 'aurora', photoUrl: 'https://example.com/photo.webp' }
    }
  });
  const withMaxSizedPhoto = settingsSchema.safeParse({
    ...settings,
    overlay: {
      ...settings.overlay,
      appearance: { width: 560, textSize: 20, style: 'aurora', photoUrl: maxSizedImageData }
    }
  });
  const withUnsafePhoto = settingsSchema.safeParse({
    ...settings,
    overlay: {
      ...settings.overlay,
      appearance: { width: 560, textSize: 20, style: 'aurora', photoUrl: 'javascript:alert(1)' }
    }
  });

  expect(withUploadedPhoto.success).toBe(true);
  expect(withRemotePhoto.success).toBe(true);
  expect(withMaxSizedPhoto.success).toBe(true);
  expect(withUnsafePhoto.success).toBe(false);
  expect(settingsSchema.safeParse({
    ...settings,
    alertMusic: { notificationSound: 'sparkle' }
  }).success).toBe(true);
  expect(settingsSchema.safeParse({
    ...settings,
    alertMusic: { notificationSound: 'crink-bell' }
  }).success).toBe(true);
  expect(settingsSchema.safeParse({
    ...settings,
    alertMusic: { notificationSound: 'unknown' }
  }).success).toBe(false);
});

test.each([
  'http://tako.id/overlay/alert?overlay_key=test-key',
  'https://example.com/overlay/alert?overlay_key=test-key',
  'javascript:alert(1)'
])('rejects unsafe Tako overlay URLs: %s', (overlayUrl) => {
  expect(settingsSchema.safeParse({
    ...settings,
    integration: { ...settings.integration, overlayUrl }
  }).success).toBe(false);
});

test('accepts the signed Tako payment-success callback format for gifts and top-ups', () => {
  const giftCallback = {
    event: 'payment.success',
    data: {
      id: '00000000-0000-4000-8000-000000000010',
      status: 'success',
      amount: 50000,
      price: 50000,
      paymentMethod: 'qris',
      createdAt: '2026-07-02T10:30:00.000Z',
      relatedGiftId: '00000000-0000-4000-8000-000000000011'
    }
  };
  const topUpCallback = {
    ...giftCallback,
    data: { ...giftCallback.data, relatedGiftId: null }
  };

  expect(takoPaymentCallbackSchema.safeParse(giftCallback).success).toBe(true);
  expect(takoPaymentCallbackSchema.safeParse(topUpCallback).success).toBe(true);
});

test('rejects Tako callbacks without a successful payment or related gift identifier shape', () => {
  const callback = {
    event: 'payment.success',
    data: {
      id: '00000000-0000-4000-8000-000000000010',
      status: 'pending',
      amount: 50000,
      relatedGiftId: null
    }
  };

  expect(takoPaymentCallbackSchema.safeParse(callback).success).toBe(false);
});

test('accepts only supported video content types and valid base64 uploads', () => {
  expect(studioVideoUploadSchema.safeParse({
    name: 'intro.mp4',
    contentType: 'video/mp4',
    contentBase64: Buffer.from('video').toString('base64')
  }).success).toBe(true);
  expect(studioVideoUploadSchema.safeParse({
    name: 'intro.avi',
    contentType: 'video/x-msvideo',
    contentBase64: Buffer.from('video').toString('base64')
  }).success).toBe(false);
  expect(studioVideoUploadSchema.safeParse({
    name: 'intro.mp4',
    contentType: 'video/mp4',
    contentBase64: 'not base64!'
  }).success).toBe(false);
  expect(studioVideoUploadSchema.safeParse({
    name: 'intro.mp4',
    contentType: 'video/mp4',
    contentBase64: 'AA=A'
  }).success).toBe(false);
});

test('validates large base64 video uploads without overflowing the regex stack', () => {
  const contentBase64 = Buffer.alloc(1024 * 1024).toString('base64');
  expect(studioVideoUploadSchema.safeParse({
    name: 'large-video.mp4',
    contentType: 'video/mp4',
    contentBase64
  }).success).toBe(true);
});

test('validates transparent overlay scene sources and defaults safely', () => {
  expect(studioOverlaySceneSchema.parse({})).toEqual({
    enabled: false,
    sources: [],
    animation: 'none',
    audioEnabled: false,
    videoVolume: 70,
    filters: { brightness: 100, contrast: 100, saturation: 100 }
  });
  expect(studioOverlaySceneSchema.safeParse({
    enabled: true,
    sources: [{ id: crypto.randomUUID(), type: 'camera', enabled: true }],
    animation: 'fade',
    audioEnabled: false,
    videoVolume: 70
  }).success).toBe(false);
  expect(studioOverlaySceneSchema.safeParse({
    enabled: true,
    sources: [{ id: crypto.randomUUID(), type: 'video', videoId: 'not-a-uuid', enabled: true }],
    animation: 'fade',
    audioEnabled: false,
    videoVolume: 70
  }).success).toBe(false);
  expect(studioOverlaySceneSchema.safeParse({
    filters: { brightness: 151, contrast: 100, saturation: 100 }
  }).success).toBe(false);
});
