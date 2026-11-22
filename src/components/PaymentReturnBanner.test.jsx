import { expect, test, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { PaymentReturnBanner } from './PaymentReturnBanner';

test('cleans payment return parameters without dropping the selected dashboard menu', async () => {
  const onCheckStatus = vi.fn();
  window.history.pushState(
    {},
    '',
    '/undangan-dashboard?menu=invitations&order_id=order-123&transaction_status=settlement#payments',
  );

  render(<PaymentReturnBanner onCheckStatus={onCheckStatus} />);

  await waitFor(() => expect(onCheckStatus).toHaveBeenCalledWith('order-123'));
  const currentUrl = new URL(window.location.href);
  expect(currentUrl.pathname).toBe('/undangan-dashboard');
  expect(currentUrl.searchParams.get('menu')).toBe('invitations');
  expect(currentUrl.searchParams.has('order_id')).toBe(false);
  expect(currentUrl.searchParams.has('transaction_status')).toBe(false);
  expect(currentUrl.hash).toBe('#payments');
});
