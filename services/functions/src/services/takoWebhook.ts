import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyTakoSignature(body: string, token: string, signature: string): boolean {
  if (!token || !/^[\da-f]{64}$/i.test(signature)) return false;

  const expected = createHmac('sha256', token).update(body, 'utf8').digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(expected, received);
}
