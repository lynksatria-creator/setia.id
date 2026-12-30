import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { giftEventSchema, takoPaymentCallbackSchema } from '../../../shared/schemas/validation.js';

const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function isValidTakoAccountId(accountId: string): boolean {
  return uuidPattern.test(accountId) || /^acct_[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(accountId);
}

export function isUuidAccountId(accountId: string): boolean {
  return uuidPattern.test(accountId);
}

export function verifyTakoSignature(body: string, token: string, signature: string): boolean {
  if (!token || !/^[\da-f]{64}$/i.test(signature)) return false;

  const expected = createHmac('sha256', token).update(body, 'utf8').digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(expected, received);
}

export function createTakoOverlayToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashTakoOverlayToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function verifyTakoOverlayToken(storedHash: string | null | undefined, token: string): boolean {
  if (!storedHash || !/^[\da-f]{64}$/i.test(storedHash) || !/^[\da-z_-]{43}$/i.test(token)) return false;
  const expected = Buffer.from(storedHash, 'hex');
  const actual = Buffer.from(hashTakoOverlayToken(token), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function mapTakoWebhookPayload(body: unknown) {
  const callback = takoPaymentCallbackSchema.safeParse(body);
  if (!callback.success) return giftEventSchema.parse(body);

  const payment = callback.data.data;
  if (payment.relatedGiftId === null) return null;

  return giftEventSchema.parse({
    gifterName: 'Tako supporter',
    giftName: 'Gift Tako',
    amount: payment.amount,
    message: payment.paymentMethod
      ? `Dukungan melalui Tako (${payment.paymentMethod})`
      : 'Dukungan melalui Tako',
    timestamp: payment.createdAt
  });
}
