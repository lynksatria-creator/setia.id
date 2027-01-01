import { useState } from 'react';
import type { ComponentProps, CSSProperties } from 'react';
import { Body1, Button, Card, CardHeader, Field, FluentProvider, Input, createLightTheme } from '@fluentui/react-components';
import type { BrandVariants } from '@fluentui/react-components';
import { EyeOffRegular, EyeRegular, MailRegular, MicRegular } from '@fluentui/react-icons';
import { api } from '../../../api';
import './live-dashboard.css';

const brandRamp: BrandVariants = {
  10: '#1b1015', 20: '#33202a', 30: '#4a2a36', 40: '#673746', 50: '#844655', 60: '#9f5869',
  70: '#bb6a7b', 80: '#d37b91', 90: '#ed9aae', 100: '#f3acbd', 110: '#f7becb',
  120: '#facdda', 130: '#fcdce5', 140: '#fdebf0', 150: '#fff5f7', 160: '#ffffff'
};
const theme = createLightTheme(brandRamp);
const liveRoutePrefix = window.location.hostname.toLowerCase() === 'allert.auroramedia.online' ? '' : '/live';
const dashboardRoute = `${liveRoutePrefix}/`;
const loginRoute = `${liveRoutePrefix}/login`;
const createAccountRoute = `${liveRoutePrefix}/create-account`;

function PasswordInput(props: Omit<ComponentProps<typeof Input>, 'type' | 'contentAfter'>) {
  const [visible, setVisible] = useState(false);
  return <Input
    {...props}
    type={visible ? 'text' : 'password'}
    contentAfter={
      <button
        type="button"
        className="live-password-visibility"
        aria-label={visible ? 'Sembunyikan password' : 'Tampilkan password'}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOffRegular /> : <EyeRegular />}
      </button>
    }
  />;
}

export default function LiveLogin({ mode = 'login' }: { mode?: 'login' | 'create' }) {
  const themeId = (() => {
    const stored = window.localStorage.getItem('setia-live-theme');
    return ['rose-elegant','midnight-blue','emerald','sunset','monochrome','custom'].includes(stored ?? '') ? stored : 'rose-elegant';
  })();
  let customBackground = '#120f12';
  let customAccent = '#ed9aae';
  try {
    const stored = JSON.parse(window.localStorage.getItem('setia-live-custom-theme') ?? '{}') as { background?: string; accent?: string };
    customBackground = stored.background || customBackground;
    customAccent = stored.accent || customAccent;
  } catch {}
  const themeStyle = themeId === 'custom' ? ({
    '--live-coral': customAccent,
    ...(customBackground.startsWith('http') ? {
      backgroundImage: `linear-gradient(rgba(12,9,12,.72), rgba(12,9,12,.88)), url("${customBackground}")`
    } : { background: customBackground })
  } as CSSProperties) : undefined;

  const creating = mode === 'create';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [code, setCode] = useState('');
  const [requested, setRequested] = useState(false);
  const [useOtpLogin, setUseOtpLogin] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const requestCode = async () => {
    setError('');
    setStatus('');
    const emailAddress = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) {
      setError('Masukkan email lengkap, contoh nama@gmail.com.');
      return;
    }
    if (creating && !name.trim()) {
      setError('Enter your name.');
      return;
    }
    if (creating && password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    if (creating && password !== passwordConfirmation) {
      setError('Passwords do not match.');
      return;
    }
    try {
      const result = creating
        ? await api.register(name.trim(), emailAddress, password)
        : await api.requestOtp(emailAddress);
      setRequested(true);
      setCode('');
      const expiresInMinutes = Math.ceil(result.expiresInSeconds / 60);
      setStatus(result.delivery === 'email'
        ? `Kode OTP telah dikirim ke email Anda. Berlaku ${expiresInMinutes} menit.`
        : `Mode lokal: OTP tidak dikirim lewat email. Periksa terminal Azure Functions untuk kode OTP. Berlaku ${expiresInMinutes} menit.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to request a verification code.');
    }
  };

  const signIn = async () => {
    setError('');
    setStatus('');
    const emailAddress = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) {
      setError('Masukkan email lengkap, contoh nama@gmail.com.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    try {
      await api.login(emailAddress, password);
      window.history.pushState({}, '', dashboardRoute);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to sign in.');
    }
  };

  const verify = async () => {
    setError('');
    try {
      await api.verifyOtp(email.trim(), code.trim());
      window.history.pushState({}, '', dashboardRoute);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to sign in.');
    }
  };

  return (
    <FluentProvider theme={theme}>
      <main className={`live-login live-theme-${themeId}`} style={themeStyle}>
        <Card className="live-login-card">
          <CardHeader header={<a className="live-brand live-login-brand" href={dashboardRoute}><span className="live-brand-mark"><MicRegular /></span><span><small>LIVE GIFT ALERT</small></span></a>} />
          <div><span className="live-eyebrow">{creating ? 'START YOUR CREATOR ACCOUNT' : 'CREATOR ACCESS'}</span>
            <h1>{creating ? 'Create your account' : 'Welcome back'}</h1>
            <p>{creating ? 'Set up an account to manage gifts, speech, and live alerts.' : 'Sign in to continue to your live creator dashboard.'}</p>
          </div>
          {creating && !requested && (
            <Field label="Name" validationState={error ? 'error' : 'none'} validationMessage={error}>
              <Input autoComplete="name" value={name} onChange={(_, data) => {
                setName(data.value);
                if (error) setError('');
              }} />
            </Field>
          )}
          <Field label="Email address" hint="Masukkan email lengkap, contoh nama@gmail.com." validationState={error ? 'error' : 'none'} validationMessage={error}>
            <Input type="text" inputMode="email" autoComplete="email" value={email} onChange={(_, data) => {
              setEmail(data.value);
              if (error) setError('');
            }} placeholder="nama@gmail.com" />
          </Field>
          {creating && !requested && (
            <>
              <Field label="Password" hint="Use at least 8 characters." validationState={error ? 'error' : 'none'} validationMessage={error}>
                <PasswordInput autoComplete="new-password" value={password} onChange={(_, data) => {
                  setPassword(data.value);
                  if (error) setError('');
                }} />
              </Field>
              <Field label="Confirm password" validationState={error ? 'error' : 'none'} validationMessage={error}>
                <PasswordInput autoComplete="new-password" value={passwordConfirmation} onChange={(_, data) => {
                  setPasswordConfirmation(data.value);
                  if (error) setError('');
                }} />
              </Field>
            </>
          )}
          {!creating && !requested && !useOtpLogin && (
            <Field label="Password" validationState={error ? 'error' : 'none'} validationMessage={error}>
              <PasswordInput autoComplete="current-password" value={password} onChange={(_, data) => {
                setPassword(data.value);
                if (error) setError('');
              }} />
            </Field>
          )}
          {requested ? (
            <>
              <Field label="Six-digit verification code" validationState={error ? 'error' : 'none'} validationMessage={error}>
                <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(_, data) => setCode(data.value)} />
              </Field>
              {status && <Body1 className="live-login-hint">{status}</Body1>}
              <Button appearance="primary" disabled={code.trim().length !== 6} onClick={() => void verify()}>{creating ? 'Finish creating account' : 'Sign in'}</Button>
              <Button appearance="subtle" onClick={() => void requestCode()}>Resend code</Button>
              <Button appearance="subtle" onClick={() => { setRequested(false); setCode(''); setStatus(''); }}>Use another email</Button>
            </>
          ) : creating ? (
            <Button appearance="primary" icon={<MailRegular />} onClick={() => void requestCode()}>Create account</Button>
          ) : useOtpLogin ? (
            <Button appearance="primary" icon={<MailRegular />} onClick={() => void requestCode()}>Email me a sign-in code</Button>
          ) : (
            <>
              <Button appearance="primary" onClick={() => void signIn()}>Sign in</Button>
              <Button appearance="subtle" onClick={() => { setUseOtpLogin(true); setError(''); }}>Sign in with an email code</Button>
            </>
          )}
          {status && !requested && <Body1 className="live-login-hint">{status}</Body1>}
          <div className="live-auth-switch">{creating ? <>Already have an account? <a href={loginRoute}>Sign in</a></> : <>New to Setia.id? <a href={createAccountRoute}>Create account</a></>}</div>
          <a className="live-auth-back" href={dashboardRoute}>← Return to live dashboard</a>
        </Card>
      </main>
    </FluentProvider>
  );
}
