import { useEffect, useState } from 'react';
import SuperAdminNav from '../components/SuperAdminNav';
import { adminApi } from '../lib/api';
import { getAdminScope, SUPER_ADMIN_SESSION_KEY } from '../lib/adminSession';
import { getSiteUrl } from '../lib/siteDomains';

const adminPanels = [
  { title: 'SEO Semua Website', description: 'Atur judul, deskripsi, frasa pencarian, dan metadata untuk setiap website.', href: '/setia-creative-admin/seo' },
  { title: 'Portal Admin', description: 'Kelola konten dan pengaturan website utama.', href: '/portal-admin' },
  { title: 'Gibrig Admin', description: 'Kelola konten Gibrig Entertainment.', href: '/gibrig-admin' },
  { title: 'Nunuy Wedding Admin', description: 'Kelola paket dan konten wedding.', href: '/nunuy-admin' },
  { title: 'Nuansa Invite Website Admin', description: 'Kelola konten publik, tampilan, dan kontak website Nuansa Invite.', href: '/undangan-website-admin' },
  { title: 'Nuansa Invite Admin', description: 'Kelola paket, pembayaran, dan undangan pengguna.', href: '/undangan-admin' },
];

const websites = [
  { title: 'Portal utama', href: getSiteUrl('aurora') },
  { title: 'Gibrig Entertainment', href: getSiteUrl('entertainment', '/gibrig') },
  { title: 'Nunuy Nadhifa Wedding', href: getSiteUrl('nunuy', '/nunuy-nadhifa-wedding') },
  { title: 'Nuansa Invite', href: getSiteUrl('invitation', '/undangan') },
];

const scopedPanels = {
  nunuy: { title: 'Nunuy Wedding Admin', href: '/nunuy-admin' },
  gibrig: { title: 'Entertainment Musik Admin', href: '/gibrig-admin' },
  invitation: { title: 'Nuansa Invite Website Admin', href: '/undangan-website-admin' },
};

export default function SuperAdminHome({ onLogin }) {
  const [token, setToken] = useState(() => sessionStorage.getItem(SUPER_ADMIN_SESSION_KEY));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryStep, setRecoveryStep] = useState('login');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const scope = getAdminScope(token);
  const scopedPanel = scope && scope !== 'all' ? scopedPanels[scope] : null;

  useEffect(() => {
    if (token && scopedPanel && onLogin) onLogin(scopedPanel.href);
  }, [onLogin, scopedPanel, token]);

  const handleLogin = async (event) => {
    event.preventDefault();
    setError('');
    setStatus('');
    setIsLoading(true);
    try {
      const result = await adminApi.login({ email, password });
      const accessToken = result.access_token;
      const nextScope = getAdminScope(accessToken);
      sessionStorage.setItem(SUPER_ADMIN_SESSION_KEY, accessToken);
      setToken(accessToken);
      setPassword('');
      if (nextScope === 'all') onLogin?.();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordResetRequest = async (event) => {
    event.preventDefault();
    setError('');
    setStatus('');
    setIsLoading(true);
    try {
      const result = await adminApi.requestPasswordReset({ email });
      setRecoveryStep('confirm');
      setStatus(result.message);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordResetConfirmation = async (event) => {
    event.preventDefault();
    setError('');
    setStatus('');
    if (newPassword !== confirmNewPassword) {
      setError('Konfirmasi kata sandi baru tidak sama.');
      return;
    }
    setIsLoading(true);
    try {
      const result = await adminApi.confirmPasswordReset({
        email,
        code: recoveryCode,
        new_password: newPassword,
      });
      setRecoveryStep('login');
      setRecoveryCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPassword('');
      setStatus(result.message);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  };

  const returnToLogin = () => {
    setRecoveryStep('login');
    setRecoveryCode('');
    setNewPassword('');
    setConfirmNewPassword('');
    setError('');
    setStatus('');
  };

  const logout = () => {
    sessionStorage.removeItem(SUPER_ADMIN_SESSION_KEY);
    setToken(null);
  };

  if (token && scope && scope !== 'all') {
    if (scopedPanel && onLogin) return null;
    return (
      <main className="super-admin-home">
        <header className="billing-admin-header">
          <a className="brand" href={getSiteUrl('aurora')}><span className="logo-mark">A</span>Aurora Media</a>
          <div><span>Akses panel terbatas</span><button onClick={logout}>Keluar</button></div>
        </header>
        <div className="super-admin-content">
          <section className="super-admin-intro">
            <p className="eyebrow">Akun admin situs</p>
            <h1>{scopedPanel?.title || 'Panel admin'}</h1>
            <p>Akun ini hanya dapat mengelola website yang ditetapkan.</p>
            {scopedPanel ? <a className="primary-btn" href={scopedPanel.href}>Buka panel</a> : null}
          </section>
        </div>
      </main>
    );
  }

  if (!token || !scope) {
    return (
      <main className="billing-admin-login super-admin-login">
        <a className="brand" href="/"><span className="logo-mark">S</span>Setia Creative</a>
        <form
          className="billing-admin-login-card"
          onSubmit={recoveryStep === 'login' ? handleLogin : recoveryStep === 'request' ? handlePasswordResetRequest : handlePasswordResetConfirmation}
        >
          <p className="eyebrow">{recoveryStep === 'login' ? 'Satu akses untuk semua panel' : 'Pemulihan akun admin'}</p>
          <h1>{recoveryStep === 'login' ? 'Super Admin' : recoveryStep === 'request' ? 'Lupa kata sandi?' : 'Atur kata sandi baru'}</h1>
          <p>
            {recoveryStep === 'login'
              ? 'Masuk dengan akun admin situs atau Super Admin.'
              : recoveryStep === 'request'
                ? 'Masukkan email admin terdaftar untuk menerima kode verifikasi.'
                : `Masukkan kode yang dikirim ke ${email} dan buat kata sandi baru.`}
          </p>
          {recoveryStep !== 'confirm' ? (
            <label>
              Email admin
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
          ) : (
            <>
              <label>
                Kode verifikasi
                <input
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  value={recoveryCode}
                  onChange={(event) => setRecoveryCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </label>
              <label>
                Kata sandi baru
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={72}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
              </label>
              <label>
                Konfirmasi kata sandi baru
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={72}
                  value={confirmNewPassword}
                  onChange={(event) => setConfirmNewPassword(event.target.value)}
                  required
                />
              </label>
              <small className="super-admin-password-hint">Gunakan minimal 8 karakter dengan huruf besar, huruf kecil, dan angka.</small>
            </>
          )}
          {recoveryStep === 'login' ? (
            <>
              <label>Kata sandi<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
              <button className="super-admin-forgot-link" type="button" onClick={() => { setError(''); setStatus(''); setRecoveryStep('request'); }}>
                Lupa kata sandi?
              </button>
            </>
          ) : null}
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {status ? <p className="auth-status" role="status">{status}</p> : null}
          <button className="primary-btn" disabled={isLoading}>
            {isLoading
              ? 'Memproses…'
              : recoveryStep === 'login'
                ? 'Masuk'
                : recoveryStep === 'request'
                  ? 'Kirim kode verifikasi'
                  : 'Simpan kata sandi baru'}
          </button>
          {recoveryStep === 'login' ? (
            <a className="super-admin-public-link" href="/undangan">Kunjungi website Nuansa Invite</a>
          ) : (
            <button className="super-admin-forgot-link super-admin-recovery-back" type="button" onClick={returnToLogin}>
              Kembali ke masuk
            </button>
          )}
        </form>
      </main>
    );
  }

  return (
    <main className="super-admin-home">
      <header className="billing-admin-header">
        <a className="brand" href="/setia-creative-admin"><span className="logo-mark">S</span>Super Admin</a>
        <div>
          <span>Sesi admin aktif</span>
          <button onClick={logout}>Keluar</button>
        </div>
      </header>
      <SuperAdminNav />
      <div className="super-admin-content">
        <section className="super-admin-intro">
          <p className="eyebrow">Setia Creative · Control center</p>
          <h1>Kelola semua panel dari satu tempat.</h1>
          <p>Sesi login yang sama berlaku untuk seluruh panel admin. Buka website publik langsung dari navigasi Website.</p>
        </section>
        <section className="super-admin-section" aria-labelledby="admin-panels-heading">
          <div className="super-admin-section-heading">
            <div><p className="eyebrow">Pengelolaan</p><h2 id="admin-panels-heading">Panel admin</h2></div>
          </div>
          <div className="super-admin-card-grid">
            {adminPanels.map((panel) => (
              <a className="super-admin-card" href={panel.href} key={panel.href}>
                <span>ADMIN PANEL</span>
                <h3>{panel.title}</h3>
                <p>{panel.description}</p>
                <strong>Buka panel <span aria-hidden="true">↗</span></strong>
              </a>
            ))}
          </div>
        </section>
        <section className="super-admin-section" aria-labelledby="websites-heading">
          <div className="super-admin-section-heading">
            <div><p className="eyebrow">Pratinjau publik</p><h2 id="websites-heading">Website</h2></div>
          </div>
          <div className="super-admin-website-links">
            {websites.map((website) => <a href={website.href} key={website.href}>{website.title}<span aria-hidden="true">↗</span></a>)}
          </div>
        </section>
      </div>
    </main>
  );
}
