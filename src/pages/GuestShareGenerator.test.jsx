import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getEventTitlePlaceholder, GuestShareGenerator } from './Dashboard';

test.each([
  ['Pernikahan', 'Contoh: Pernikahan Aulia & Farhan'],
  ['Aqiqah', 'Contoh: Aqiqah Aisyah Putri'],
  ['Wisuda', 'Contoh: Wisuda Naira Putri'],
  ['Seminar', 'Contoh: Seminar Digital Marketing 2026'],
])('uses a %s-specific event title example', (eventType, placeholder) => {
  expect(getEventTitlePlaceholder(eventType)).toBe(placeholder);
});

const invitation = {
  id: 'invitation-1',
  slug: 'hari-bahagia',
  title: 'Aulia & Farhan',
  status: 'published',
};

test('creates a personalized invitation URL and WhatsApp message for a guest', () => {
  render(<GuestShareGenerator invitation={invitation} isActive />);

  fireEvent.change(screen.getByLabelText('Nama tamu undangan'), {
    target: { value: 'Bpk. Andi & Keluarga' },
  });

  const personalUrl = new URL(screen.getByLabelText('Link undangan personal').textContent);
  expect(personalUrl.pathname).toBe('/undangan/hari-bahagia');
  expect(personalUrl.searchParams.get('to')).toBe('Bpk. Andi & Keluarga');
  expect(screen.getByLabelText('Link undangan personal').textContent).not.toContain('%20');

  const whatsappUrl = new URL(screen.getByRole('link', { name: 'Kirim via WhatsApp' }).href);
  const message = whatsappUrl.searchParams.get('text');
  expect(message).toContain('*Bpk. Andi & Keluarga*');
  expect(message).toContain(personalUrl.href);
});

test('hides generated slug suffix and encoded spaces from the displayed link', () => {
  const generatedInvitation = { ...invitation, title: 'Majelis', slug: 'majelis-afa5557' };
  render(<GuestShareGenerator invitation={generatedInvitation} isActive />);
  fireEvent.change(screen.getByLabelText('Nama tamu undangan'), {
    target: { value: 'Bapak Wira' },
  });

  const displayedUrl = screen.getByLabelText('Link undangan personal').textContent;
  expect(displayedUrl).toContain('/undangan/majelis?to=Bapak Wira');
  expect(displayedUrl).not.toContain('afa5557');
  expect(displayedUrl).not.toContain('%20');
});

test('requires publication before sharing an active invitation', () => {
  render(<GuestShareGenerator invitation={{ ...invitation, status: 'active' }} isActive />);

  expect(screen.getByRole('button', { name: 'Salin link tamu' }).disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Kirim via WhatsApp' }).disabled).toBe(true);
});

test('falls back to legacy clipboard copy when modern clipboard access is denied', async () => {
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const clipboardWrite = vi.fn().mockRejectedValue(new Error('Permission denied'));
  const legacyCopy = vi.fn().mockReturnValue(true);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWrite },
  });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: legacyCopy });
  render(<GuestShareGenerator invitation={{ ...invitation, title: 'Majelis', slug: 'majelis-afa5557' }} isActive />);
  fireEvent.change(screen.getByLabelText('Nama tamu undangan'), {
    target: { value: 'Bapak Wira' },
  });

  fireEvent.click(screen.getByRole('button', { name: 'Salin link tamu' }));

  expect(await screen.findByText('Tautan tamu berhasil disalin.')).toBeDefined();
  expect(clipboardWrite).toHaveBeenCalledWith(expect.stringContaining('/undangan/majelis-afa5557?to=Bapak%20Wira'));
  expect(legacyCopy).toHaveBeenCalledWith('copy');

  if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
  else delete navigator.clipboard;
  if (originalExecCommand) Object.defineProperty(document, 'execCommand', originalExecCommand);
  else delete document.execCommand;
});
