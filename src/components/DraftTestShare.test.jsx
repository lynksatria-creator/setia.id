import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import DraftTestShare from './DraftTestShare';
import { invitationsApi } from '../lib/api';

const createDraftTestShares = vi.spyOn(invitationsApi, 'createDraftTestShares');

afterEach(() => {
  createDraftTestShares.mockReset();
});

const invitation = {
  id: 'invitation-1',
  title: 'Alya & Bima',
  updated_at: '2026-01-01T10:00:00+00:00',
};

test('creates a temporary draft link and prepares WhatsApp for each tester manually', async () => {
  createDraftTestShares.mockResolvedValue({
    testers: [{
      token: 'test-token-1',
      recipient_name: 'Andi',
      expires_at: '2026-01-02T10:00:00+00:00',
    }],
  });
  render(<DraftTestShare invitation={invitation} token="owner-token" />);

  fireEvent.change(screen.getByLabelText('Nama tester 1'), { target: { value: 'Andi' } });
  fireEvent.change(screen.getByLabelText('Nomor WhatsApp tester 1'), { target: { value: '08123456789' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buat link tester' }));

  const whatsappLink = await screen.findByRole('link', { name: 'Buka WhatsApp untuk Andi' });
  const whatsappUrl = new URL(whatsappLink.href);
  expect(whatsappUrl.pathname).toBe('/628123456789');
  expect(whatsappUrl.searchParams.get('text')).toContain('/undangan-test-preview/test-token-1');
  expect(createDraftTestShares).toHaveBeenCalledWith('owner-token', 'invitation-1', [{ name: 'Andi' }]);
  expect(screen.getByText(/Link tester siap/)).toBeInTheDocument();
});

test('does not request links for an invalid tester phone number', async () => {
  render(<DraftTestShare invitation={invitation} token="owner-token" />);

  fireEvent.change(screen.getByLabelText('Nama tester 1'), { target: { value: 'Andi' } });
  fireEvent.change(screen.getByLabelText('Nomor WhatsApp tester 1'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buat link tester' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('nomor WhatsApp Indonesia yang valid');
  expect(createDraftTestShares).not.toHaveBeenCalled();
});
