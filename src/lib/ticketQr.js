const TICKET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;
const TICKET_PATH_PATTERN = /^\/undangan-ticket\/([A-Za-z0-9_-]{32,64})\/?$/;
const PERSONAL_INVITATION_PATH_PATTERN = /^\/(?:undangan|i)\/[A-Za-z0-9-]+\/?$/;

export function extractNuansaInviteTicketToken(value, origin = window.location.origin) {
  const scannedValue = String(value ?? '').trim();
  if (TICKET_TOKEN_PATTERN.test(scannedValue)) return scannedValue;

  let scannedUrl;
  try {
    scannedUrl = new URL(scannedValue, origin);
  } catch {
    throw new Error('QR yang dipindai bukan tiket barcode Nuansa Invite.');
  }

  if (!['http:', 'https:'].includes(scannedUrl.protocol)) {
    throw new Error('QR yang dipindai bukan tiket barcode Nuansa Invite.');
  }

  const ticketPath = scannedUrl.pathname.match(TICKET_PATH_PATTERN);
  if (ticketPath) return ticketPath[1];

  if (PERSONAL_INVITATION_PATH_PATTERN.test(scannedUrl.pathname)) {
    const ticketToken = scannedUrl.searchParams.get('ticket') || '';
    if (TICKET_TOKEN_PATTERN.test(ticketToken)) return ticketToken;
  }

  throw new Error('QR yang dipindai bukan tiket barcode Nuansa Invite.');
}
