import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyTakoSignature } from '../src/services/takoWebhook.js';

describe('Tako webhook signatures', () => {
  it('accepts a matching HMAC-SHA-256 signature for the JSON body', () => {
    const token = 'tako-webhook-test-token';
    const body = JSON.stringify({ gifterName: 'Viewer', amount: 10 });
    const signature = createHmac('sha256', token).update(body).digest('hex');

    expect(verifyTakoSignature(body, token, signature)).toBe(true);
  });

  it('rejects missing tokens, malformed signatures, and mismatched signatures', () => {
    expect(verifyTakoSignature('{}', '', '')).toBe(false);
    expect(verifyTakoSignature('{}', 'token', 'not-a-signature')).toBe(false);
    expect(verifyTakoSignature('{}', 'token', '0'.repeat(64))).toBe(false);
  });
});
