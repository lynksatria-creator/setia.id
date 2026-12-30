import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isUuidAccountId, isValidTakoAccountId, mapTakoWebhookPayload, verifyTakoSignature } from '../src/services/takoWebhook.js';

describe('Tako webhook signatures', () => {
  it('accepts only supported account identifier formats for webhook routing', () => {
    expect(isValidTakoAccountId('00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuidAccountId('00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isValidTakoAccountId('acct_00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuidAccountId('acct_00000000-0000-4000-8000-000000000001')).toBe(false);
    expect(isValidTakoAccountId('invalid-smoke-account')).toBe(false);
  });

  it('verifies the exact raw JSON body without normalizing its whitespace', () => {
    const token = 'tako-webhook-test-token';
    const body = JSON.stringify({ gifterName: 'Viewer', amount: 10 }, null, 2);
    const signature = createHmac('sha256', token).update(body).digest('hex');

    expect(verifyTakoSignature(body, token, signature)).toBe(true);
    expect(verifyTakoSignature(JSON.stringify(JSON.parse(body)), token, signature)).toBe(false);
  });

  it('rejects missing tokens, malformed signatures, and mismatched signatures', () => {
    expect(verifyTakoSignature('{}', '', '')).toBe(false);
    expect(verifyTakoSignature('{}', 'token', 'not-a-signature')).toBe(false);
    expect(verifyTakoSignature('{}', 'token', '0'.repeat(64))).toBe(false);
  });

  it('maps successful Tako gift payments into Allert gift events', () => {
    expect(mapTakoWebhookPayload({
      event: 'payment.success',
      data: {
        id: '00000000-0000-4000-8000-000000000010',
        status: 'success',
        amount: 50000,
        paymentMethod: 'qris',
        createdAt: '2026-07-02T10:30:00.000Z',
        relatedGiftId: '00000000-0000-4000-8000-000000000011'
      }
    })).toEqual({
      gifterName: 'Tako supporter',
      giftName: 'Gift Tako',
      amount: 50000,
      message: 'Dukungan melalui Tako (qris)',
      timestamp: '2026-07-02T10:30:00.000Z'
    });
  });

  it('ignores Tako top-up callbacks and preserves legacy flat webhook events', () => {
    expect(mapTakoWebhookPayload({
      event: 'payment.success',
      data: {
        id: '00000000-0000-4000-8000-000000000010',
        status: 'success',
        amount: 50000,
        relatedGiftId: null
      }
    })).toBeNull();
    expect(mapTakoWebhookPayload({ gifterName: 'Viewer', amount: 10 })).toMatchObject({
      gifterName: 'Viewer',
      amount: 10,
      message: ''
    });
  });
});
