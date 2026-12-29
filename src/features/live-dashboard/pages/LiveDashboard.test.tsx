import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import LiveDashboard from './LiveDashboard';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

test('loads plans for a guest without requiring authentication', async () => {
  render(<LiveDashboard initialPage="plans" />);

  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Choose your plan' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Free Trial' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Monthly' })).toBeDefined();
  });
});

test('offers sign-in and account creation when a guest opens the private overlay', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    error: { message: 'Authentication is required' }
  }), { status: 401 })));
  render(<LiveDashboard initialPage="overlay" />);

  await waitFor(() => {
    expect(screen.getByRole('link', { name: 'Masuk' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Buat akun' })).toBeDefined();
  });
});
