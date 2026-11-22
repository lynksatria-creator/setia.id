import { expect, test } from 'vitest';
import { extractNuansaInviteTicketToken } from './ticketQr';

const ticketToken = `01${'t'.repeat(41)}`;

test('extracts the token from a Nuansa Invite ticket barcode URL', () => {
  expect(extractNuansaInviteTicketToken(
    `https://invite.example.com/undangan-ticket/${ticketToken}`,
  )).toBe(ticketToken);
});

test('extracts the ticket token from a personalized invitation URL', () => {
  expect(extractNuansaInviteTicketToken(
    `https://invite.example.com/i/hari-bahagia?to=Alya&ticket=${ticketToken}`,
  )).toBe(ticketToken);
});

test('rejects generic invitation links without a guest ticket token', () => {
  expect(() => extractNuansaInviteTicketToken(
    'https://invite.example.com/undangan/hari-bahagia',
  )).toThrow('QR yang dipindai bukan tiket barcode Nuansa Invite.');
});
