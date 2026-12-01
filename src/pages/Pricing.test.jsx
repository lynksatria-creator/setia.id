import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { billingApi } from '../lib/api';
import Pricing from './Pricing';

afterEach(() => {
  vi.restoreAllMocks();
});

test('only the Basic package is selectable while other packages are coming soon', async () => {
  const plans = [
    { id: 'basic', name: 'Basic', enabled: true, price: 99000, features: [] },
    { id: 'premium', name: 'Premium', enabled: false, price: 249000, features: [] },
    { id: 'business', name: 'Business', enabled: false, price: 599000, features: [] },
  ];
  const onChoose = vi.fn();
  vi.spyOn(billingApi, 'getConfig').mockResolvedValue({ plans });

  render(<Pricing plans={plans} onChoose={onChoose} />);

  const basicButton = await screen.findByRole('button', { name: 'Pilih paket Basic' });
  const premiumButton = screen.getByRole('button', { name: 'Segera hadir untuk Premium' });
  const businessButton = screen.getByRole('button', { name: 'Segera hadir untuk Business' });

  expect(basicButton).toBeEnabled();
  expect(premiumButton).toBeDisabled();
  expect(businessButton).toBeDisabled();
  expect(screen.getAllByText('Segera Hadir')).toHaveLength(4);

  fireEvent.click(basicButton);
  fireEvent.click(premiumButton);
  fireEvent.click(businessButton);

  expect(onChoose).toHaveBeenCalledTimes(1);
  expect(onChoose).toHaveBeenCalledWith(plans[0]);
});
