import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LiveLogin from './LiveLogin';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.unstubAllGlobals();
});

test('registers a named account and verifies its email before creating a session', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), window.location.origin).pathname;
    if (path === '/api/live/auth/register') {
      return new Response(JSON.stringify({ expiresInSeconds: 600, delivery: 'email' }));
    }
    if (path === '/api/live/auth/otp/verify') {
      return new Response(JSON.stringify({
        session: 'verified-session',
        user: { id: 'account-1', name: 'Creator Name', email: 'creator@example.com', role: 'user' }
      }));
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected request' } }), { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<LiveLogin mode="create" />);

  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Creator Name' } });
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'creator@example.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-secure-password' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'a-secure-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

  fireEvent.change(await screen.findByLabelText('Six-digit verification code'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Finish creating account' }));

  await waitFor(() => expect(window.localStorage.getItem('setia-live-session')).toBe('verified-session'));
  expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/live/auth/register', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ name: 'Creator Name', email: 'creator@example.com', password: 'a-secure-password' })
  }));
});

test('signs in with email and password', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    session: 'login-session',
    user: { id: 'account-1', name: 'Creator Name', email: 'creator@example.com', role: 'user' }
  })));
  vi.stubGlobal('fetch', fetchMock);
  render(<LiveLogin />);

  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'creator@example.com' } });
  const passwordInput = screen.getByLabelText('Password') as HTMLInputElement;
  expect(passwordInput.type).toBe('password');
  fireEvent.change(passwordInput, { target: { value: 'a-secure-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tampilkan password' }));
  expect(passwordInput.type).toBe('text');
  expect(passwordInput.value).toBe('a-secure-password');
  fireEvent.click(screen.getByRole('button', { name: 'Sembunyikan password' }));
  expect(passwordInput.type).toBe('password');
  expect(passwordInput.value).toBe('a-secure-password');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => expect(window.localStorage.getItem('setia-live-session')).toBe('login-session'));
  expect(fetchMock).toHaveBeenCalledWith('/api/live/auth/login', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ email: 'creator@example.com', password: 'a-secure-password' })
  }));
});
