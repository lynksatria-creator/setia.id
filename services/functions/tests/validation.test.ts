import { expect, test } from 'vitest';
import { settingsSchema } from '../../shared/schemas/validation.js';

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
