import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  Avatar, Badge, Body1, Button, Card, CardHeader, Caption1, Field, FluentProvider, Input,
  Menu, MenuButton, MenuItem, MenuList, MenuPopover, MenuTrigger, MessageBar, MessageBarBody,
  Select, Skeleton, SkeletonItem, Switch, Table, TableBody, TableCell, TableHeader,
  TableHeaderCell, TableRow, Tab, TabList, Toolbar, ToolbarButton, createLightTheme
} from '@fluentui/react-components';
import type { BrandVariants } from '@fluentui/react-components';
import {
  ArrowRepeatAllRegular, CalendarRegular, CheckmarkRegular, GiftRegular, HistoryRegular, PaintBrushRegular,
  HomeRegular, MicRegular, PauseRegular, PlayRegular, SettingsRegular, SkipForward30Regular,
  VideoRegular
} from '@fluentui/react-icons';
import { api, getLiveOverlayWebhookUrl, getTakoOverlayEventUrl, signOutUser } from '../../../api';
import { readThemeBackground, saveThemeBackground, uploadedBackgroundKey } from '../themeStorage';
import StudioPanel from './StudioPanel';
import { takoLiveOverlays, takoRunningTextUrl } from '../takoOverlays';
import type {
  AdminAccount, AlertMusicRule, AlertMusicTrack, AlertNotificationSound, AuditEntry, CreatorSettings, GiftRecord, Plan, PlanId, QueueAction, QueueItem, SubscriptionTerm, User
} from '../../../api';
import './live-dashboard.css';

const brandRamp: BrandVariants = {
  10: '#1b1015', 20: '#33202a', 30: '#4a2a36', 40: '#673746', 50: '#844655', 60: '#9f5869',
  70: '#bb6a7b', 80: '#d37b91', 90: '#ed9aae', 100: '#f3acbd', 110: '#f7becb',
  120: '#facdda', 130: '#fcdce5', 140: '#fdebf0', 150: '#fff5f7', 160: '#ffffff'
};
const theme = createLightTheme(brandRamp);

export type PageKey = 'dashboard' | 'plans' | 'history' | 'settings' | 'theme' | 'overlay' | 'studio' | 'admin';
type LiveThemeId = 'rose-elegant' | 'midnight-blue' | 'emerald' | 'sunset' | 'monochrome' | 'custom';
type LiveAnimation = 'none' | 'fade' | 'float' | 'pulse';
interface CustomTheme {
  background: string;
  accent: string;
  animation: LiveAnimation;
}

const themeOptions: Array<{ id: LiveThemeId; name: string; accent: string }> = [
  { id: 'rose-elegant', name: 'Rose Elegan', accent: '#ed9aae' },
  { id: 'midnight-blue', name: 'Midnight Blue', accent: '#79a9ff' },
  { id: 'emerald', name: 'Emerald Luxe', accent: '#62d6ae' },
  { id: 'sunset', name: 'Golden Sunset', accent: '#f0a86b' },
  { id: 'monochrome', name: 'Silver Monochrome', accent: '#d9dde4' },
  { id: 'custom', name: 'Tema Custom', accent: '#ed9aae' }
];

const loadStoredTheme = (): LiveThemeId => {
  const stored = window.localStorage.getItem('setia-live-theme');
  return themeOptions.some((theme) => theme.id === stored) ? stored as LiveThemeId : 'rose-elegant';
};

const loadCustomTheme = (): CustomTheme => {
  try {
    const stored = JSON.parse(window.localStorage.getItem('setia-live-custom-theme') ?? '{}') as Partial<CustomTheme>;
    return {
      background: stored.background || '#120f12',
      accent: stored.accent || '#ed9aae',
      animation: stored.animation || 'float'
    };
  } catch {
    return { background: '#120f12', accent: '#ed9aae', animation: 'float' };
  }
};

const liveRoutePrefix = window.location.hostname.toLowerCase() === 'allert.auroramedia.online' ? '' : '/live';
const routes: Record<PageKey, string> = {
  dashboard: `${liveRoutePrefix}/`,
  plans: `${liveRoutePrefix}/plans`,
  history: `${liveRoutePrefix}/history`,
  settings: `${liveRoutePrefix}/settings`,
  theme: `${liveRoutePrefix}/theme`,
  overlay: `${liveRoutePrefix}/overlay`,
  studio: `${liveRoutePrefix}/studio`,
  admin: `${liveRoutePrefix}/admin/subscriptions`
};
const signInRoute = `${liveRoutePrefix}/login`;
const createAccountRoute = `${liveRoutePrefix}/create-account`;
const money = (amount: number) => `Rp${new Intl.NumberFormat('id-ID').format(amount)}`;
const dateLabel = (value: string | null) => value ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value)) : 'Pending payment';
function getTakoOverlayUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || !['tako.id', 'www.tako.id'].includes(url.hostname)
      || !/^\/(?:c\/[^/]+\/)?overlay\/alert\/?$/.test(url.pathname)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

const maxAlertPhotoBytes = 1024 * 1024;
const maxAlertPhotoSourceBytes = 10 * 1024 * 1024;

function getAlertPhotoContentType(file: File): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp') return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  return null;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Foto tidak dapat dibaca.'));
    };
    reader.onerror = () => reject(new Error('Foto tidak dapat dibaca.'));
    reader.readAsDataURL(blob);
  });
}

async function readAlertPhoto(file: File): Promise<string> {
  const contentType = getAlertPhotoContentType(file);
  if (!contentType) throw new Error('Pilih foto PNG, JPG, atau WEBP.');
  if (file.size <= maxAlertPhotoBytes) return readBlobAsDataUrl(new Blob([file], { type: contentType }));
  if (typeof createImageBitmap !== 'function') throw new Error('Browser tidak mendukung kompresi foto otomatis.');

  const image = await createImageBitmap(file);
  try {
    const maxDimension = 1200;
    const resize = Math.min(1, maxDimension / Math.max(image.width, image.height));
    let width = Math.max(1, Math.round(image.width * resize));
    let height = Math.max(1, Math.round(image.height * resize));
    let quality = 0.88;

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Browser tidak dapat memproses foto.');
      context.drawImage(image, 0, 0, width, height);
      const compressed = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/webp', quality);
      });
      if (!compressed) throw new Error('Foto gagal dikompres.');
      if (compressed.size <= maxAlertPhotoBytes) return readBlobAsDataUrl(compressed);
      width = Math.max(1, Math.floor(width * 0.8));
      height = Math.max(1, Math.floor(height * 0.8));
      quality = Math.max(0.5, quality - 0.08);
    }

    throw new Error('Foto masih terlalu besar setelah dikompres. Coba pilih foto lain.');
  } finally {
    image.close();
  }
}

function createTakoOverlayHtml(endpoint: string, token: string): string {
  const endpointLiteral = JSON.stringify(endpoint);
  const tokenLiteral = JSON.stringify(token);
  return `<template id="allert-tako-event-data">
  <span class="allert-gifter-name">{{gifterName}}</span>
  <span class="allert-message">{{message}}</span>
  <span class="allert-amount">{{amount}}</span>
  <span class="allert-formatted-amount">{{formattedAmount}}</span>
  <span class="allert-gifter-picture">{{gifterPicture}}</span>
  <span class="allert-timestamp">{{timestamp}}</span>
</template>
<script>
(() => {
  const template = document.getElementById('allert-tako-event-data');
  if (!template) return;
  const read = (selector) => template.content.querySelector(selector)?.textContent?.trim() ?? '';
  const rawAmount = read('.allert-amount').replace(/[^\\d]/g, '');
  const parsedAmount = Number(rawAmount);
  const rawTimestamp = Date.parse(read('.allert-timestamp'));
  const event = {
    gifterName: read('.allert-gifter-name') || 'Tako supporter',
    giftName: 'Tako alert',
    message: read('.allert-message'),
    amount: Number.isSafeInteger(parsedAmount) ? parsedAmount : 0,
    formattedAmount: read('.allert-formatted-amount') || undefined,
    timestamp: Number.isFinite(rawTimestamp) ? new Date(rawTimestamp).toISOString() : new Date().toISOString()
  };
  const picture = read('.allert-gifter-picture');
  if (/^https?:\\/\\//i.test(picture)) event.gifterPicture = picture;
  fetch(${endpointLiteral}, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ token: ${tokenLiteral}, event })
  }).catch((error) => console.error('[Allert] Event Tako gagal dikirim:', error));
})();
</script>`;
}

export default function LiveDashboard({ initialPage = 'dashboard' }: { initialPage?: PageKey }) {
  const [page, setPage] = useState<PageKey>(initialPage);
  const [themeId, setThemeId] = useState<LiveThemeId>(loadStoredTheme);
  const [customTheme, setCustomTheme] = useState<CustomTheme>(loadCustomTheme);
  const [customBackgroundUrl, setCustomBackgroundUrl] = useState('');
  const [themeUploadStatus, setThemeUploadStatus] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [gifts, setGifts] = useState<GiftRecord[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queuePaused, setQueuePaused] = useState(false);
  const [settings, setSettings] = useState<CreatorSettings | null>(null);
  const [publicOverlayLink, setPublicOverlayLink] = useState('');
  const [subscription, setSubscription] = useState<Awaited<ReturnType<typeof api.getCurrentSubscription>> | null>(null);
  const [checkoutRetrySubscriptionId, setCheckoutRetrySubscriptionId] = useState<string | null>(null);
  const [retryingCheckout, setRetryingCheckout] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('Creator support extension');
  const [term, setTerm] = useState<SubscriptionTerm>('1-month');

  useEffect(() => setPage(initialPage), [initialPage]);

  useEffect(() => {
    if (themeId !== 'custom' || customTheme.background !== uploadedBackgroundKey) {
      setCustomBackgroundUrl('');
      return;
    }
    let activeUrl = '';
    let cancelled = false;
    void readThemeBackground().then((blob) => {
      if (!blob || cancelled) return;
      activeUrl = URL.createObjectURL(blob);
      setCustomBackgroundUrl(activeUrl);
    }).catch((caught) => {
      if (!cancelled) setThemeUploadStatus(caught instanceof Error ? caught.message : 'Gambar tema gagal dimuat.');
    });
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [themeId, customTheme.background]);

  const setTheme = (next: LiveThemeId) => {
    setThemeId(next);
    window.localStorage.setItem('setia-live-theme', next);
  };

  const setCustomThemeValue = (patch: Partial<CustomTheme>) => {
    setCustomTheme((current) => {
      const next = { ...current, ...patch };
      window.localStorage.setItem('setia-live-custom-theme', JSON.stringify(next));
      return next;
    });
  };

  const load = async (target = page) => {
    setLoading(true);
    setError('');
    setNotice('');
    if (target === 'theme') {
      setLoading(false);
      return;
    }
    try {
      if (target === 'plans') {
        setPlans(await api.getPlans());
        const currentUser = await api.getCurrentUser();
        setUser(currentUser);
        if (currentUser) setSubscription(await api.getCurrentSubscription());
        return;
      }
      const [currentUser, currentSubscription] = await Promise.all([
        api.getCurrentUser(),
        api.getCurrentSubscription()
      ]);
      setUser(currentUser);
      setSubscription(currentSubscription);
      if (target === 'dashboard') {
        const [today, queueResult, currentSettings] = await Promise.all([
          api.getTodayGifts(), api.getQueue(), api.getSettings()
        ]);
        setGifts(today.gifts);
        setQueue(queueResult.items);
        setQueuePaused(queueResult.paused);
        setSettings(currentSettings);
      } else if (target === 'history') {
        setGifts((await api.getGiftHistory()).gifts);
      } else if (target === 'settings' || target === 'overlay' || target === 'studio') {
        const [currentSettings, shareLink] = await Promise.all([api.getSettings(), api.getPublicOverlayLink()]);
        setSettings(currentSettings);
        setPublicOverlayLink(shareLink);
      } else if (target === 'admin') {
        if (currentUser?.role !== 'super_admin') throw new Error('Super admin access is required.');
        setAccounts((await api.getAdminAccounts('active')).accounts);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load live data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(page); }, [page]);

  useEffect(() => {
    if (page !== 'dashboard') return;
    let active = true;
    let polling = false;
    const refreshLiveData = async () => {
      if (polling) return;
      polling = true;
      try {
        const [today, queueResult] = await Promise.all([api.getTodayGifts(), api.getQueue()]);
        if (!active) return;
        setGifts(today.gifts);
        setQueue(queueResult.items);
        setQueuePaused(queueResult.paused);
        setError((current) => current.startsWith('Live update failed:') ? '' : current);
      } catch (caught) {
        if (active) setError(`Live update failed: ${caught instanceof Error ? caught.message : 'Unable to refresh gifts and queue.'}`);
      } finally {
        polling = false;
      }
    };
    const timer = window.setInterval(() => void refreshLiveData(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [page]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('order_id')) return;
    let attempts = 0;
    let active = true;
    const refreshPaymentStatus = async () => {
      try {
        const current = await api.getCurrentSubscription();
        if (!active) return;
        setSubscription(current);
        if (current.status === 'active') {
          setNotice('Pembayaran berhasil diverifikasi. Paket Anda sudah aktif.');
          window.clearInterval(timer);
          return;
        }
        attempts += 1;
        if (attempts >= 40) {
          setNotice('Pembayaran sedang diverifikasi oleh Midtrans. Status paket akan diperbarui otomatis.');
          window.clearInterval(timer);
        }
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : 'Status pembayaran belum dapat diperiksa.');
        window.clearInterval(timer);
      }
    };
    const timer = window.setInterval(() => void refreshPaymentStatus(), 3000);
    void refreshPaymentStatus();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const navigate = (next: PageKey) => {
    setPage(next);
    window.history.pushState({}, '', routes[next]);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const updateAction = async (action: QueueAction) => {
    const target = queue[0];
    if (!target && action !== 'pause' && action !== 'resume') return;
    try {
      await api.updateQueue(target?.id ?? '', action);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Queue action failed.');
    }
  };

  const replayGift = async (gift: GiftRecord) => {
    try {
      const replayed = await api.replayGift(gift.id);
      setGifts((current) => current.map((item) => item.id === gift.id ? replayed : item));
      setNotice(`${gift.gifter}'s ${gift.gift} ditampilkan kembali di overlay.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Replay failed.');
    }
  };

  const playQueueItem = async (item: QueueItem) => {
    try {
      await api.playQueueItem(item.id);
      setNotice(`Alert ${item.gifter} dikirim ke overlay.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Alert gagal dikirim ke overlay.');
    }
  };

  const testAlert = async () => {
    try {
      await api.testAlertToOverlay();
      setNotice('Tes alert dikirim ke overlay tanpa menambah riwayat atau total gift.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Tes alert gagal dikirim ke overlay.');
    }
  };

  const setGiftOverlayVisibility = async (gift: GiftRecord) => {
    try {
      const updated = await api.setGiftOverlayVisibility(gift.id, !gift.overlayVisible);
      setGifts((current) => current.map((item) => item.id === gift.id ? updated : item));
      setNotice(updated.overlayVisible ? 'Gift akan ditampilkan di overlay.' : 'Gift disembunyikan dari overlay.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Overlay visibility could not be updated.');
    }
  };

  const retryCheckout = async () => {
    if (!checkoutRetrySubscriptionId) {
      await load();
      return;
    }
    setRetryingCheckout(true);
    setError('');
    try {
      const checkout = await api.createCheckout(checkoutRetrySubscriptionId);
      setCheckoutRetrySubscriptionId(null);
      window.location.assign(checkout.checkoutUrl);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to create payment checkout.');
    } finally {
      setRetryingCheckout(false);
    }
  };

  const selectPlan = async (planId: PlanId) => {
    setCheckoutRetrySubscriptionId(null);
    setError('');
    try {
      const pendingPlan = subscription?.status === 'pending' &&
        subscription.plan.id === planId &&
        subscription.id !== 'current'
        ? subscription
        : null;
      const result = pendingPlan
        ? { subscription: pendingPlan, checkoutRequired: true }
        : await api.selectPlan(planId);
      setSubscription(result.subscription);
      if (result.checkoutRequired) {
        setCheckoutRetrySubscriptionId(result.subscription.id);
        const checkout = await api.createCheckout(result.subscription.id);
        setCheckoutRetrySubscriptionId(null);
        window.location.assign(checkout.checkoutUrl);
      } else {
        setNotice('Your 7-day free trial is active. Enjoy your live session!');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to select plan.');
    }
  };

  const extend = async (account: AdminAccount) => {
    try {
      const result = await api.extendAccount(account.id, { term, reason });
      setAccounts((current) => current.map((entry) => entry.id === account.id
        ? { ...entry, expiresAt: result.subscription.expiresAt ?? entry.expiresAt }
        : entry));
      setAuditEntries((current) => [result.auditEntry, ...current]);
      setNotice(`Access extended for ${account.email}; an audit entry has been recorded.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to extend access.');
    }
  };

  const logout = () => {
    signOutUser();
    setUser(null);
    window.history.pushState({}, '', signInRoute);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const navItems = [
    { key: 'dashboard' as const, label: 'Live Dashboard', icon: <HomeRegular /> },
    { key: 'studio' as const, label: 'Studio Kontrol', icon: <VideoRegular /> },
    { key: 'plans' as const, label: 'Plans & billing', icon: <CalendarRegular /> },
    { key: 'history' as const, label: 'Gift History', icon: <HistoryRegular /> },
    { key: 'settings' as const, label: 'Speech & Overlay', icon: <SettingsRegular /> },
    { key: 'theme' as const, label: 'Pengaturan Tema', icon: <PaintBrushRegular /> },
    { key: 'overlay' as const, label: 'Transparent Overlay', icon: <VideoRegular /> },
    ...(user?.role === 'super_admin' ? [{ key: 'admin' as const, label: 'Admin subscriptions', icon: <CheckmarkRegular /> }] : [])
  ];
  const pageTitle: Record<PageKey, string> = {
    dashboard: 'Live Dashboard', plans: 'Choose your plan', history: 'Gift History',
    settings: 'Speech & Overlay Settings', theme: 'Pengaturan Tema', overlay: 'Transparent Overlay',
    studio: 'Studio Kontrol', admin: 'Active subscriptions'
  };
  const total = useMemo(() => gifts.reduce((sum, gift) => sum + gift.amount, 0), [gifts]);
  const takoOverlayPreviewUrl = getTakoOverlayUrl(settings?.integration?.overlayUrl ?? '');

  return (
    <FluentProvider theme={theme}>
      <div
        className={`live-shell live-theme-${themeId} live-animation-${customTheme.animation}${page === 'overlay' ? ' live-shell-overlay' : ''}`}
        style={themeId === 'custom' ? ({
          '--live-coral': customTheme.accent,
          '--live-bg': customTheme.background,
          ...((customTheme.background.startsWith('http') || customTheme.background === uploadedBackgroundKey) ? {
            backgroundImage: `linear-gradient(rgba(12,9,12,.72), rgba(12,9,12,.88)), url("${customTheme.background.startsWith('http') ? customTheme.background : customBackgroundUrl}")`
          } : { background: customTheme.background })
        } as CSSProperties) : undefined}
      >
        {page === 'overlay' ? <OverlayView /> : <>
        <header className="live-header">
          <a className="live-brand" href="/" onClick={(event) => { event.preventDefault(); navigate('dashboard'); }}>
            <span className="live-brand-mark"><MicRegular /></span><span><small>LIVE GIFT ALERT</small></span>
          </a>
          <Toolbar>
            <Badge appearance="tint" color={user ? 'success' : 'warning'}>{user ? 'Signed in' : 'Guest'}</Badge>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <MenuButton icon={<Avatar name={user?.name || user?.email || 'Guest'} size={30} />}>{user?.name || user?.email || 'Guest creator'}</MenuButton>
              </MenuTrigger>
              <MenuPopover><MenuList>
                {user ? <MenuItem onClick={logout}>Sign out</MenuItem> : <MenuItem onClick={() => { window.history.pushState({}, '', signInRoute); window.dispatchEvent(new PopStateEvent('popstate')); }}>Sign in</MenuItem>}
                <MenuItem onClick={() => { window.history.pushState({}, '', createAccountRoute); window.dispatchEvent(new PopStateEvent('popstate')); }}>Create account</MenuItem>
              </MenuList></MenuPopover>
            </Menu>
          </Toolbar>
        </header>
        <div className="live-layout">
          <aside className="live-sidebar">
            <Caption1 className="live-sidebar-label">Workspace</Caption1>
            <nav className="live-nav" aria-label="Live dashboard navigation">
              {navItems.map((item) => (
                <button type="button" key={item.key} className={`live-nav-item${page === item.key ? ' active' : ''}`} onClick={() => navigate(item.key)}>
                  {item.icon}<span>{item.label}</span>
                </button>
              ))}
            </nav>
            <Card className="live-plan-card">
              <CardHeader header={<Body1>{subscription?.plan.name ?? 'Free Trial'}</Body1>} />
              <Caption1>{subscription?.status === 'active' ? `Active through ${dateLabel(subscription.expiresAt)}` : 'Select a plan to unlock creator tools'}</Caption1>
              <Button appearance="secondary" size="small" onClick={() => navigate('plans')}>Manage plan</Button>
            </Card>
          </aside>
          <main className="live-main">
            <div className="live-page-heading">
              <div><Caption1 className="live-eyebrow">CREATOR CONSOLE / {page === 'admin' ? 'ADMIN' : 'LIVE'}</Caption1><h1>{pageTitle[page]}</h1></div>
              {page === 'dashboard' && <Badge appearance="tint" color="informative">LIVE</Badge>}
            </div>
            {notice && <MessageBar intent="success"><MessageBarBody>{notice}</MessageBarBody></MessageBar>}
            {loading ? (
              <div className="live-loading"><Skeleton><SkeletonItem /><SkeletonItem /><SkeletonItem /></Skeleton></div>
            ) : error ? (
              <>
                <MessageBar intent="error"><MessageBarBody>{error}
                  <Button appearance="secondary" size="small" disabled={retryingCheckout}
                    onClick={() => void retryCheckout()}>
                    {retryingCheckout ? 'Retrying checkout…' : checkoutRetrySubscriptionId ? 'Retry checkout' : 'Retry'}
                  </Button>
                  {error.toLowerCase().includes('auth') && <Button appearance="primary" size="small" onClick={() => {
                    window.history.pushState({}, '', signInRoute);
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }}>Sign in</Button>}
                </MessageBarBody></MessageBar>
                {error.toLowerCase().includes('auth') && <section className="live-register-promo">
                  <span className="live-register-promo-orbit" aria-hidden="true" />
                  <Caption1 className="live-section-kicker">MULAI LIVE DENGAN LEBIH BERKESAN</Caption1>
                  <h2>Setiap gift layak mendapat momen spesial.</h2>
                  <p>Buat akun gratis, atur alert dan suara sesuai gayamu, lalu sambut setiap dukungan dengan lebih meriah.</p>
                  <Button appearance="primary" onClick={() => {
                    window.history.pushState({}, '', createAccountRoute);
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }}>Buat akun dan mulai</Button>
                </section>}
              </>
            ) : page === 'dashboard' ? (
              <>
                <div className="live-kpis">
                  <Card className="live-kpi"><span className="live-kpi-icon"><GiftRegular /></span><Caption1>Today&apos;s total</Caption1><strong>{money(total)}</strong><Caption1>Gift value this session</Caption1></Card>
                  <Card className="live-kpi"><span className="live-kpi-icon"><CalendarRegular /></span><Caption1>Gift count</Caption1><strong>{gifts.length}</strong><Caption1>Events received today</Caption1></Card>
                  <Card className="live-kpi"><span className="live-kpi-icon"><MicRegular /></span><Caption1>Speech queue</Caption1><strong>{queue.length}</strong><Caption1>{queue.filter((item) => item.state === 'queued').length} waiting · {queue.some((item) => item.state === 'speaking') ? '1 speaking' : 'idle'}</Caption1></Card>
                </div>
                <section className="live-content-grid">
                  <Card className="live-panel">
                    <CardHeader header={<div><Caption1 className="live-section-kicker">PLAYBACK</Caption1><h2>Incoming queue</h2></div>} action={<Badge appearance="tint" color="warning">{queue.length} ITEMS</Badge>} />
                    {queue.length === 0 ? <EmptyState title="Queue is empty" body="New gift messages will appear here." action={() => navigate('overlay')} actionLabel="Open overlay" /> :
                      <div className="live-queue-list">{queue.map((item, index) => <div key={item.id} className="live-queue-item">
                        <span className="live-queue-rank">{String(index + 1).padStart(2, '0')}</span>
                        <span className="live-person-initial">{item.gifter.slice(0, 1)}</span>
                        <div className="live-queue-copy"><strong>{item.gifter}</strong><span>{item.gift} · {item.amount.toLocaleString('id-ID')} coins</span><small>{item.text}</small></div>
                        <Badge appearance="tint" color={item.state === 'speaking' ? 'success' : 'warning'}>{item.state}</Badge>
                        <Button className="live-queue-play" appearance="subtle" size="small" icon={<PlayRegular />}
                          aria-label={`Putar alert ${item.gifter} di overlay`}
                          title="Putar alert ini di overlay"
                          onClick={() => void playQueueItem(item)} />
                      </div>)}</div>}
                  </Card>
                  <Card className="live-panel live-table-card">
                    <CardHeader header={<div><Caption1 className="live-section-kicker">RECENT EVENTS</Caption1><h2>Gift activity</h2></div>} action={<Button appearance="subtle" onClick={() => navigate('history')}>View all →</Button>} />
                    <GiftTable gifts={gifts} compact onReplay={replayGift} onToggleOverlay={setGiftOverlayVisibility} />
                  </Card>
                </section>
                <section className="live-control-card" aria-label="Alert controls">
                  <header className="live-control-card-header">
                    <Caption1 className="live-section-kicker">LIVE ALERT</Caption1>
                    <strong>Alert</strong>
                    <Badge appearance="tint" color={queuePaused ? 'warning' : 'success'}>
                      {queuePaused ? 'Speech paused' : 'Speech ready'}
                    </Badge>
                  </header>
                  <Toolbar className="live-action-bar">
                    <ToolbarButton icon={<PauseRegular />} aria-pressed={queuePaused} onClick={() => void updateAction('pause')}>Pause</ToolbarButton>
                    <ToolbarButton icon={<PlayRegular />} aria-pressed={!queuePaused} onClick={() => void updateAction('resume')}>Resume</ToolbarButton>
                    <ToolbarButton icon={<SkipForward30Regular />} disabled={!queue.length} onClick={() => void updateAction('skip')}>Next</ToolbarButton>
                    <ToolbarButton icon={<ArrowRepeatAllRegular />} onClick={() => void load('dashboard')}>Refresh</ToolbarButton>
                    <ToolbarButton appearance="primary" icon={<CheckmarkRegular />} onClick={() => void testAlert()}>Tes</ToolbarButton>
                    <span className="live-control-divider" aria-hidden="true" />
                    <ToolbarButton icon={<ArrowRepeatAllRegular />} disabled={!queue.length} onClick={() => void updateAction('repeat')}>Repeat</ToolbarButton>
                    <ToolbarButton icon={<CheckmarkRegular />} disabled={!queue.length} onClick={() => void updateAction('mark_read')}>Mark played</ToolbarButton>
                  </Toolbar>
                </section>
                <Card className="live-panel live-tako-preview">
                  <CardHeader
                    header={<div><Caption1 className="live-section-kicker">TAKO / LIVE OVERLAY</Caption1><h2>Tampilan overlay Tako</h2></div>}
                    action={takoOverlayPreviewUrl
                      ? <a className="live-tako-overlay-link" href={takoOverlayPreviewUrl} target="_blank" rel="noreferrer">Buka di Tako ↗</a>
                      : <Button appearance="secondary" size="small" onClick={() => navigate('settings')}>Atur link overlay</Button>}
                  />
                  {takoOverlayPreviewUrl
                    ? <div className="live-tako-preview-frame">
                      <iframe
                        src={takoOverlayPreviewUrl}
                        title="Pratinjau overlay alert Tako"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    : <EmptyState title="Link overlay Tako belum diatur" body="Tambahkan link overlay alert Tako di Speech & Overlay Settings untuk menampilkannya di sini." />}
                  <p className="live-tako-preview-note">Pratinjau ini hanya menampilkan visual Tako. Untuk menyinkronkan gift baru ke riwayat dan antrean Allert, buat kode integrasi pada Pengaturan lalu pasang snippet Custom HTML di overlay alert Tako.</p>
                </Card>
                <Card className="live-panel live-tako-preview">
                  <CardHeader
                    header={<div><Caption1 className="live-section-kicker">TAKO / RUNNING TEXT</Caption1><h2>Teks berjalan</h2></div>}
                    action={<a className="live-tako-overlay-link" href={takoRunningTextUrl} target="_blank" rel="noreferrer">Buka di Tako ↗</a>}
                  />
                  <div className="live-tako-preview-frame">
                    <iframe
                      src={takoRunningTextUrl}
                      title="Pratinjau Running Text Tako"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <p className="live-tako-preview-note">Pratinjau ini menampilkan overlay Running Text akun Tako Anda. Untuk menampilkannya saat live, tambahkan URL ini sebagai Browser Source di LIVE Studio.</p>
                </Card>
              </>
            ) : page === 'plans' ? (
              plans.length ? <section className="live-plans-grid">
                {plans.map((plan) => <Card key={plan.id} className={`live-plan-option${subscription?.plan.id === plan.id ? ' selected' : ''}`}>
                  <Caption1 className="live-section-kicker">{plan.durationLabel.toUpperCase()} ACCESS</Caption1><h2>{plan.name}</h2>
                  <strong className="live-plan-price">{plan.price === 0 ? 'Free' : money(plan.price)}</strong>
                  <p>{plan.accessDescription}</p>
                  <ul><li>Live gift dashboard</li><li>Speech queue and replay</li><li>Transparent overlay</li></ul>
                  {subscription?.id !== 'current' && subscription?.plan.id === plan.id && <Badge appearance="tint" color={subscription.status === 'active' ? 'success' : 'warning'}>{subscription.status === 'active' ? 'CURRENT PLAN' : 'PAYMENT PENDING'}</Badge>}
                  <Button appearance={plan.price === 0 ? 'primary' : 'secondary'} onClick={() => void selectPlan(plan.id)}>{plan.price === 0 ? 'Start 7-day trial' : 'Continue to payment'}</Button>
                </Card>)}
              </section> : <EmptyState title="Plans are temporarily unavailable" body="Try again in a moment to view available subscription options." action={() => void load()} actionLabel="Reload plans" />
            ) : page === 'history' ? (
              <Card className="live-panel live-table-card">
                <CardHeader header={<div><Caption1 className="live-section-kicker">GIFT ARCHIVE</Caption1><h2>Recent gifts</h2></div>} action={<Button appearance="secondary" onClick={() => void load()}>Refresh</Button>} />
                <p className="live-archive-sync-note">
                  Gift baru dari Tako masuk otomatis saat sinkronisasi aktif dan snippet Custom HTML terpasang di overlay alert. Riwayat gift lama tidak dapat ditarik otomatis dari Tako.
                </p>
                {gifts.length ? <GiftTable gifts={gifts} onReplay={replayGift} onToggleOverlay={setGiftOverlayVisibility} /> : <EmptyState title="Belum ada gift tersinkron" body="Aktifkan sinkronisasi Tako di Pengaturan dan pasang snippet Custom HTML pada overlay alert Tako agar gift baru masuk otomatis." />}
              </Card>
            ) : page === 'studio' ? (
              settings ? (
                <StudioPanel
                  settings={settings}
                  publicOverlayLink={publicOverlayLink}
                  onAnimationChange={(animation) => setCustomThemeValue({ animation })}
                  onSaveSettings={async (nextSettings) => {
                    const saved = await api.updateSettings(nextSettings);
                    setSettings(saved);
                    setNotice('Kontrol suara alert berhasil disimpan.');
                  }}
                />
              ) : <EmptyState title="Pengaturan studio belum tersedia" body="Muat ulang atau pastikan Anda sudah masuk ke akun." action={() => void load()} actionLabel="Muat ulang" />
            )
            : page === 'settings' ? settings ? (
              <SettingsPanel
                settings={settings}
                setSettings={setSettings}
                accountId={user?.id ?? ''}
                publicOverlayLink={publicOverlayLink}
                onSave={async () => {
                try { setSettings(await api.updateSettings(settings)); setNotice('Your speech and overlay settings are saved.'); }
                catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to save settings.'); }
              }} />
            ) : <EmptyState title="Pengaturan belum tersedia" body="Coba muat ulang atau pastikan Anda sudah masuk ke akun." action={() => void load()} actionLabel="Muat ulang" />
            : page === 'theme' ? (
              <ThemePanel
                themeId={themeId}
                setTheme={setTheme}
                customTheme={customTheme}
                setCustomTheme={setCustomThemeValue}
                themeUploadStatus={themeUploadStatus}
                onUploadBackground={async (file) => {
                  if (!file.type.startsWith('image/')) {
                    setThemeUploadStatus('Pilih file gambar seperti PNG, JPG, atau WEBP.');
                    return;
                  }
                  if (file.size > 10 * 1024 * 1024) {
                    setThemeUploadStatus('Ukuran gambar maksimal 10 MB.');
                    return;
                  }
                  try {
                    await saveThemeBackground(file);
                    setCustomThemeValue({ background: uploadedBackgroundKey });
                    setThemeUploadStatus(`Gambar ${file.name} berhasil dipasang.`);
                  } catch (caught) {
                    setThemeUploadStatus(caught instanceof Error ? caught.message : 'Gambar gagal disimpan.');
                  }
                }}
              />
            ) : page === 'admin' ? (
              <Card className="live-panel live-table-card">
                <CardHeader header={<div><Caption1 className="live-section-kicker">SUPER ADMIN</Caption1><h2>Active accounts</h2></div>} action={<Badge appearance="tint" color="success">{accounts.length} ACTIVE</Badge>} />
                <div className="live-admin-toolbar">
                  <Field label="Extension term"><Select value={term} onChange={(_, data) => setTerm(data.value as SubscriptionTerm)}>
                    <option value="1-month">1 month</option><option value="5-months">5 months</option><option value="1-year">1 year</option>
                  </Select></Field>
                  <Field label="Required audit reason"><Input value={reason} onChange={(_, data) => setReason(data.value)} /></Field>
                </div>
                {accounts.length ? <div className="live-table-wrap"><Table><TableHeader><TableRow><TableHeaderCell>Account</TableHeaderCell><TableHeaderCell>Plan</TableHeaderCell><TableHeaderCell>Status</TableHeaderCell><TableHeaderCell>Expires</TableHeaderCell><TableHeaderCell>Action</TableHeaderCell></TableRow></TableHeader>
                  <TableBody>{accounts.map((account) => <TableRow key={account.id}><TableCell>{account.email}</TableCell><TableCell>{account.plan.name}</TableCell><TableCell><Badge appearance="tint" color="success">Active</Badge></TableCell><TableCell>{dateLabel(account.expiresAt)}</TableCell><TableCell><Button appearance="secondary" disabled={!reason.trim()} onClick={() => void extend(account)}>Extend access</Button></TableCell></TableRow>)}</TableBody></Table></div> :
                  <EmptyState title="No active accounts" body="Active subscriptions will show here." />}
                <div className="live-audit-summary"><strong>Extension audit log</strong>
                  {auditEntries.length ? auditEntries.map((entry) => <p key={entry.id}><span>{entry.adminEmail}</span> extended <span>{accounts.find((account) => account.id === entry.accountId)?.email ?? entry.accountId}</span> by {entry.term.replace('-', ' ')}: “{entry.reason}” · {dateLabel(entry.beforeExpiresAt)} → {dateLabel(entry.afterExpiresAt)}</p>) : <Caption1>Every extension records the administrator, account, selected term, reason, and before/after expiry.</Caption1>}
                </div>
              </Card>
            ) : null}
          </main>
        </div>
        </>}
      </div>
    </FluentProvider>
  );
}

function GiftTable({ gifts, compact = false, onReplay, onToggleOverlay }: {
  gifts: GiftRecord[]; compact?: boolean; onReplay?: (gift: GiftRecord) => void;
  onToggleOverlay?: (gift: GiftRecord) => void;
}) {
  if (!gifts.length) return <EmptyState title="No gifts recorded" body="Gift events will be listed here as they arrive." />;
  const hasActions = Boolean(onReplay || onToggleOverlay);
  return (
    <div className="live-table-wrap">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHeaderCell>Gifter</TableHeaderCell>
            <TableHeaderCell>Gift</TableHeaderCell>
            <TableHeaderCell>Amount</TableHeaderCell>
            <TableHeaderCell>{compact ? 'Time' : 'Timestamp'}</TableHeaderCell>
            <TableHeaderCell>Speech</TableHeaderCell>
            {hasActions && !compact && <TableHeaderCell>Overlay actions</TableHeaderCell>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {gifts.map((gift) => (
            <TableRow key={gift.id}>
              <TableCell>
                <span className="live-person"><span className="live-person-initial">{gift.gifter.slice(0, 1)}</span>{gift.gifter}</span>
                {hasActions && compact && <div className="live-gift-actions">
                  {onToggleOverlay && <Button appearance="subtle" size="small"
                    aria-label={`${gift.overlayVisible ? 'Sembunyikan' : 'Tampilkan'} alert ${gift.gifter} ${gift.overlayVisible ? 'dari' : 'di'} overlay`}
                    onClick={() => onToggleOverlay(gift)}>{gift.overlayVisible ? 'Sembunyi' : 'Tampil'}</Button>}
                  {onReplay && <Button appearance="secondary" size="small"
                    aria-label={`Tampilkan ulang alert ${gift.gifter} di overlay`}
                    onClick={() => onReplay(gift)}>Tampilkan lagi</Button>}
                </div>}
              </TableCell>
              <TableCell>{gift.gift}</TableCell>
              <TableCell className="live-amount">{gift.amount.toLocaleString('id-ID')}</TableCell>
              <TableCell>{compact ? gift.timestamp.slice(-8) : gift.timestamp}</TableCell>
              <TableCell>
                <Badge appearance="tint" color={gift.speechState === 'speaking' ? 'success' : gift.speechState === 'queued' ? 'warning' : 'informative'}>
                  {gift.speechState === 'speaking' ? 'Sedang dibacakan'
                    : gift.speechState === 'queued' ? 'Belum dibacakan'
                      : 'Sudah dibacakan'}
                </Badge>
              </TableCell>
              {hasActions && !compact && (
                <TableCell>
                  <div className="live-gift-actions">
                    {onToggleOverlay && <Button appearance="subtle" size="small"
                      aria-label={`${gift.overlayVisible ? 'Sembunyikan' : 'Tampilkan'} alert ${gift.gifter} ${gift.overlayVisible ? 'dari' : 'di'} overlay`}
                      onClick={() => onToggleOverlay(gift)}>{gift.overlayVisible ? 'Sembunyikan' : 'Tampilkan'}</Button>}
                    {onReplay && <Button appearance="secondary" size="small"
                      aria-label={`Tampilkan ulang alert ${gift.gifter} di overlay`}
                      onClick={() => onReplay(gift)}>Tampilkan lagi</Button>}
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function EmptyState({ title, body, action, actionLabel }: { title: string; body: string; action?: () => void; actionLabel?: string }) {
  return <div className="live-empty"><span className="live-empty-icon"><GiftRegular /></span><h3>{title}</h3><p>{body}</p>{action && <Button appearance="secondary" onClick={action}>{actionLabel}</Button>}</div>;
}

function SettingsPanel({ settings, setSettings, publicOverlayLink, accountId, onSave }: {
  settings: CreatorSettings; setSettings: (settings: CreatorSettings) => void;
  publicOverlayLink: string; accountId: string; onSave: () => void;
}) {
  const [youtubeName, setYoutubeName] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [musicError, setMusicError] = useState('');
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [notificationPreviewError, setNotificationPreviewError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('');
  const [takoOverlayHtml, setTakoOverlayHtml] = useState('');
  const [creatingTakoOverlayToken, setCreatingTakoOverlayToken] = useState(false);
  const [takoOverlayError, setTakoOverlayError] = useState('');
  const webhookUrl = getLiveOverlayWebhookUrl(accountId);
  const integration = {
    enabled: false,
    provider: 'Tako.id',
    apiUrl: '',
    overlayUrl: '',
    webhookToken: '',
    webhookTokenConfigured: false,
    clearWebhookToken: false,
    overlayTokenConfigured: false,
    takoEventForwardingEnabled: true,
    ...settings.integration,
    webhookUrl
  };
  const setIntegration = (patch: Partial<NonNullable<CreatorSettings['integration']>>) => {
    setSettings({ ...settings, integration: { ...integration, ...patch, webhookUrl } });
  };
  const alertMusic = settings.alertMusic ?? { tracks: [], rules: [] };
  const notificationSound = alertMusic.notificationSound ?? 'classic';
  const previewNotificationSound = async () => {
    setNotificationPreviewError('');
    if (notificationSound === 'off') return;
    try {
      const context = new AudioContext();
      await context.resume();
      playNotificationChime(context, settings.volume / 100, notificationSound);
      window.setTimeout(() => void context.close(), 1200);
    } catch (caught) {
      setNotificationPreviewError(caught instanceof Error ? caught.message : 'Bunyi notifikasi gagal diputar.');
    }
  };
  const takoOverlayInWallpaper = /https?:\/\/(?:www\.)?tako\.id\/(?:c\/[^/]+\/)?overlay\/alert(?:[/?#]|$)/i.test(settings.overlay.wallpaperUrl);
  const takoOverlayUrl = getTakoOverlayUrl(integration.overlayUrl);
  const takoOverlayInApiUrl = integration.apiUrl.split(/\r?\n/).some((url) => getTakoOverlayUrl(url));
  const overlayAppearance = settings.overlay.appearance ?? { width: 560, textSize: 20, style: 'elegant' as const };
  const setAlertMusic = (next: CreatorSettings['alertMusic']) => setSettings({ ...settings, alertMusic: next });
  const setOverlayAppearance = (patch: Partial<CreatorSettings['overlay']['appearance']>) => setSettings({
    ...settings,
    overlay: { ...settings.overlay, appearance: { ...overlayAppearance, ...patch } }
  });
  const addMusicRule = () => setAlertMusic({
    ...alertMusic,
    rules: [...alertMusic.rules, { giftName: '', trackId: alertMusic.tracks[0]?.id ?? '' }]
  });
  const updateMusicRule = (index: number, patch: Partial<AlertMusicRule>) => setAlertMusic({
    ...alertMusic,
    rules: alertMusic.rules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule)
  });
  const addYoutubeTrack = () => {
    setMusicError('');
    try {
      const parsed = new URL(youtubeUrl.trim());
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (!['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(host)) {
        throw new Error('Tempel link video YouTube yang valid.');
      }
      if (host === 'youtu.be' ? !parsed.pathname.slice(1) : !parsed.searchParams.get('v') && !parsed.pathname.startsWith('/embed/')) {
        throw new Error('Link YouTube tidak berisi ID video.');
      }
      const track: AlertMusicTrack = {
        id: crypto.randomUUID(),
        name: youtubeName.trim() || 'Musik YouTube',
        source: 'youtube',
        url: parsed.toString()
      };
      setAlertMusic({ ...alertMusic, tracks: [...alertMusic.tracks, track] });
      setYoutubeName('');
      setYoutubeUrl('');
    } catch (caught) {
      setMusicError(caught instanceof Error ? caught.message : 'Link YouTube tidak valid.');
    }
  };
  const createTakoOverlayCode = async () => {
    setCreatingTakoOverlayToken(true);
    setTakoOverlayError('');
    try {
      const token = await api.createTakoOverlayToken();
      setTakoOverlayHtml(createTakoOverlayHtml(getTakoOverlayEventUrl(accountId), token));
    } catch (caught) {
      setTakoOverlayError(caught instanceof Error ? caught.message : 'Kode integrasi Tako gagal dibuat.');
    } finally {
      setCreatingTakoOverlayToken(false);
    }
  };

  return <Card className="live-panel live-settings">
    <div><Caption1 className="live-section-kicker">VOICE & ALERTS</Caption1><h2>Speech preferences</h2><p>Control what your audience hears and sees during the stream.</p></div>
    <div className="live-settings-grid">
      <Field label="Voice"><Select value={settings.voice} onChange={(_, data) => setSettings({ ...settings, voice: data.value })}><option>Indonesian Clara</option><option>Indonesian Ardi</option><option>English Ava</option></Select></Field>
      <Field label={`Speech rate · ${settings.speechRate.toFixed(1)}×`}><Input type="range" min="0.7" max="1.4" step="0.1" value={String(settings.speechRate)} onChange={(_, data) => setSettings({ ...settings, speechRate: Number(data.value) })} /></Field>
      <Field label={`Volume · ${settings.volume}%`}><Input type="range" min="0" max="100" value={String(settings.volume)} onChange={(_, data) => setSettings({ ...settings, volume: Number(data.value) })} /></Field>
      <Field label="Overlay position"><Select value={settings.overlay.position} onChange={(_, data) => setSettings({ ...settings, overlay: { ...settings.overlay, position: data.value as 'top' | 'bottom' } })}><option value="top">Top center</option><option value="bottom">Bottom center</option></Select></Field>
    </div>
    <div className="live-switch-list">
      <Switch checked={settings.incomingPaused} label="Mute speech only" onChange={(_, data) => setSettings({ ...settings, incomingPaused: data.checked })} />
      <Switch checked={settings.overlay.mutedVisualAlerts} label="Show visual alerts while muted" onChange={(_, data) => setSettings({ ...settings, overlay: { ...settings.overlay, mutedVisualAlerts: data.checked } })} />
    </div>
    <section className="live-overlay-customization">
      <div>
        <Caption1 className="live-section-kicker">TAMPILAN ALERT</Caption1>
        <h2>Sesuaikan tampilan alert</h2>
        <p>Atur ukuran dan gaya kartu. Perubahan diterapkan pada link overlay setelah disimpan.</p>
      </div>
      <div className="live-settings-grid">
        <Field label={`Lebar kartu alert · ${overlayAppearance.width}px`}>
          <Input aria-label="Lebar kartu alert" type="range" min="320" max="960" step="20" value={String(overlayAppearance.width)}
            onChange={(_, data) => setOverlayAppearance({ width: Number(data.value) })} />
        </Field>
        <Field label={`Ukuran teks alert · ${overlayAppearance.textSize}px`}>
          <Input aria-label="Ukuran teks alert" type="range" min="14" max="32" step="1" value={String(overlayAppearance.textSize)}
            onChange={(_, data) => setOverlayAppearance({ textSize: Number(data.value) })} />
        </Field>
        <Field label="Gaya kartu alert">
          <Select aria-label="Gaya kartu alert" value={overlayAppearance.style}
            onChange={(_, data) => setOverlayAppearance({ style: data.value as CreatorSettings['overlay']['appearance']['style'] })}>
            <option value="elegant">Elegan gelap</option>
            <option value="glass">Kaca transparan</option>
            <option value="rose">Rose lembut</option>
            <option value="light">Terang minimalis</option>
            <option value="aurora">Aurora malam</option>
          </Select>
        </Field>
      </div>
      <div className="live-alert-photo-settings">
        <Field label="Foto di samping alert" hint="Masukkan URL HTTPS atau unggah PNG, JPG, atau WEBP (maks. 10 MB; foto besar dikompres otomatis).">
          <Input aria-label="URL foto alert" type="url" value={overlayAppearance.photoUrl?.startsWith('data:') ? '' : overlayAppearance.photoUrl ?? ''}
            placeholder="https://contoh.com/foto.jpg"
            onChange={(_, data) => {
              setPhotoError('');
              setPhotoStatus('');
              setOverlayAppearance({ photoUrl: data.value });
            }} />
        </Field>
        <Field label="Unggah foto alert">
          <input aria-label="Unggah foto alert" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            disabled={uploadingPhoto}
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              setPhotoError('');
              setPhotoStatus('');
              if (!getAlertPhotoContentType(file)) {
                setPhotoError('Pilih foto PNG, JPG, atau WEBP.');
                input.value = '';
                return;
              }
              if (file.size > maxAlertPhotoSourceBytes) {
                setPhotoError('Ukuran foto maksimal 10 MB.');
                input.value = '';
                return;
              }
              setUploadingPhoto(true);
              void readAlertPhoto(file).then((photoUrl) => {
                setOverlayAppearance({ photoUrl });
                setPhotoStatus(`Foto ${file.name} siap. Simpan pengaturan untuk menerapkannya.`);
              }).catch((caught) => {
                setPhotoError(caught instanceof Error ? caught.message : 'Foto gagal dibaca.');
              }).finally(() => {
                setUploadingPhoto(false);
                input.value = '';
              });
            }} />
        </Field>
        {overlayAppearance.photoUrl && <Button appearance="subtle" onClick={() => {
          setPhotoError('');
          setPhotoStatus('');
          setOverlayAppearance({ photoUrl: '' });
        }}>Hapus foto</Button>}
      </div>
      {photoError && <MessageBar intent="error"><MessageBarBody>{photoError}</MessageBarBody></MessageBar>}
      {photoStatus && <p className="live-photo-status" role="status">{photoStatus}</p>}
      <div className="live-overlay-preview-frame">
        <span className="live-overlay-preview-label">Pratinjau alert</span>
        <article className={`live-alert-card live-alert-style-${overlayAppearance.style}`}
          style={{
            '--live-alert-width': `${overlayAppearance.width}px`,
            '--live-alert-font-size': `${overlayAppearance.textSize}px`
          } as CSSProperties}>
          {overlayAppearance.photoUrl
            ? <img className="live-alert-photo" src={overlayAppearance.photoUrl} alt="Pratinjau foto alert" />
            : <span className="live-overlay-avatar" aria-hidden="true">S</span>}
          <div className="live-alert-content">
            <span className="live-alert-kicker">Gift alert</span>
            <h1>Contoh nama mengirim <strong>100 Gift</strong></h1>
            <p>“Terima kasih sudah mendukung!”</p>
          </div>
        </article>
      </div>
    </section>
    <section className="live-music-setup">
      <div>
        <Caption1 className="live-section-kicker">MUSIC AFTER ALERT</Caption1>
        <h2>Musik setelah alert dibacakan</h2>
        <p>Tambahkan lagu lalu pilih nama gift yang akan memutarnya. Audio tersimpan di akun Anda.</p>
      </div>
      <div className="live-notification-sound">
        <Field label="Bunyi notifikasi gift" hint="Pilih nada yang terdengar setiap alert baru masuk.">
          <Select aria-label="Bunyi notifikasi gift" value={notificationSound}
            onChange={(_, data) => setAlertMusic({
              ...alertMusic,
              notificationSound: data.value as AlertNotificationSound
            })}>
            <option value="classic">Klasik · satu lonceng</option>
            <option value="double">Dobel · dua nada</option>
            <option value="sparkle">Sparkle · tiga nada</option>
            <option value="soft">Lembut · nada rendah</option>
            <option value="crink-bell">Crink Bell · lonceng berkilau</option>
            <option value="off">Tanpa bunyi</option>
          </Select>
        </Field>
        <Button appearance="secondary" disabled={notificationSound === 'off'} onClick={() => void previewNotificationSound()}>
          Coba bunyi
        </Button>
      </div>
      {notificationPreviewError && <MessageBar intent="error"><MessageBarBody>{notificationPreviewError}</MessageBarBody></MessageBar>}
      <Field label="Upload audio" hint="MP3, M4A, AAC, WAV, OGG, atau WebM · maksimum 8 MB">
        <Input type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/webm,.mp3,.m4a,.aac,.wav,.ogg,.webm"
          disabled={uploadingMusic}
          onChange={(event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            setMusicError('');
            setUploadingMusic(true);
            void api.uploadAlertMusic(file).then((track) => {
              setAlertMusic({ ...alertMusic, tracks: [...alertMusic.tracks, track] });
            }).catch((caught) => {
              setMusicError(caught instanceof Error ? caught.message : 'Audio gagal diunggah.');
            }).finally(() => {
              setUploadingMusic(false);
              input.value = '';
            });
          }} />
      </Field>
      <div className="live-music-youtube">
        <Field label="Nama lagu YouTube"><Input value={youtubeName} placeholder="Contoh: Lagu kemenangan" onChange={(_, data) => setYoutubeName(data.value)} /></Field>
        <Field label="Link YouTube"><Input type="url" value={youtubeUrl} placeholder="https://youtu.be/..." onChange={(_, data) => setYoutubeUrl(data.value)} /></Field>
        <Button appearance="secondary" onClick={addYoutubeTrack}>Tambah link</Button>
        <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(youtubeName || 'musik alert')}`} target="_blank" rel="noreferrer">Cari lagu di YouTube ↗</a>
      </div>
      {musicError && <MessageBar intent="error"><MessageBarBody>{musicError}</MessageBarBody></MessageBar>}
      {alertMusic.tracks.length > 0 && <div className="live-music-rules">
        <strong>Musik untuk gift tertentu</strong>
        {alertMusic.rules.map((rule, index) => <div className="live-music-rule" key={`${rule.trackId}-${index}`}>
          <Field label="Nama gift">
            <Input value={rule.giftName} placeholder="Contoh: Rose" onChange={(_, data) => updateMusicRule(index, { giftName: data.value })} />
          </Field>
          <Field label="Lagu">
            <Select value={rule.trackId} onChange={(_, data) => updateMusicRule(index, { trackId: data.value })}>
              {alertMusic.tracks.map((track) => <option key={track.id} value={track.id}>{track.name}</option>)}
            </Select>
          </Field>
          <Button appearance="subtle" onClick={() => setAlertMusic({
            ...alertMusic,
            rules: alertMusic.rules.filter((_, ruleIndex) => ruleIndex !== index)
          })}>Hapus</Button>
        </div>)}
        <Button appearance="secondary" onClick={addMusicRule}>Tambah pemicu gift</Button>
      </div>}
      {alertMusic.tracks.length === 0 && <p>Belum ada lagu. Upload audio atau tambahkan link YouTube, lalu atur pemicu gift.</p>}
      <Caption1>Buka overlay, lalu klik “Tes &amp; aktifkan suara” sekali agar nada notifikasi dan pembacaan pesan diizinkan browser. Di aplikasi siaran, gunakan Interact pada Browser Source. Musik tambahan diputar setelah pesan dibacakan.</Caption1>
    </section>
    <Field label="General-view wallpaper URL" hint="Gunakan URL gambar. Link alert Tako adalah Browser Source, bukan wallpaper.">
      <Input type="url" value={settings.overlay.wallpaperUrl} placeholder="https://example.com/wallpaper.jpg" onChange={(_, data) => setSettings({ ...settings, overlay: { ...settings.overlay, wallpaperUrl: data.value } })} />
    </Field>
    {takoOverlayInWallpaper && <MessageBar intent="warning"><MessageBarBody>
      Link ini adalah overlay alert Tako, bukan gambar latar. Hapus dari field wallpaper dan tambahkan sebagai Browser Source di aplikasi siaran.
    </MessageBarBody></MessageBar>}
    <Field label="Pesan halaman publik" hint="Pesan ini tampil bersama gift masuk pada link publik">
      <Input value={settings.overlay.publicMessage} maxLength={500} placeholder="Tulis pesan yang ingin ditampilkan" onChange={(_, data) => setSettings({ ...settings, overlay: { ...settings.overlay, publicMessage: data.value } })} />
    </Field>
    <div className="live-integration">
      <section className="live-tako-forward-setup" aria-label="Teruskan event Tako ke antrean Allert">
        <div>
          <Caption1 className="live-section-kicker">TAKO CUSTOM HTML</Caption1>
          <h2>Teruskan event Tako ke antrean Allert</h2>
          <p>Ikuti panduan ini untuk mengirim event yang ditampilkan oleh Custom HTML Tako ke antrean akun Allert Anda.</p>
        </div>
        <ol className="live-tako-forward-steps">
          <li><strong>Buat kode integrasi.</strong> Klik tombol di bawah, lalu salin seluruh snippet yang muncul. Kode ini khusus untuk akun Anda; jangan bagikan ke orang lain.</li>
          <li><strong>Pasang di Tako.</strong> Buka pengaturan Custom HTML pada overlay alert Tako, tempel snippet lengkap, lalu simpan. Jika sudah ada HTML kustom, cadangkan dulu sebelum menggabungkan kode.</li>
          <li><strong>Gunakan overlay yang diperbarui.</strong> Pastikan overlay alert kustom tersebut aktif/dipakai di TikTok LIVE Studio atau aplikasi streaming Anda.</li>
          <li><strong>Uji event baru.</strong> Setelah overlay tersimpan dan aktif, kirim/terima gift saat live. Buka Dashboard Allert dan periksa antrean; Pause menahan pembacaan, Resume melanjutkannya.</li>
        </ol>
        <Switch
          checked={integration.takoEventForwardingEnabled}
          label="Sinkronkan gift Tako ke Gift Archive dan antrean"
          onChange={(_, data) => setIntegration({ takoEventForwardingEnabled: data.checked })}
        />
        <Caption1>Aktif secara default. Jika dimatikan, event Tako baru tidak disimpan; event lama di arsip tetap ada.</Caption1>
        <a className="live-tako-overlay-link" href="https://help.tako.id/id/article/cara-membuat-overlay-kustom-lsezav/" target="_blank" rel="noreferrer">
          Buka panduan Custom HTML Tako ↗
        </a>
        <MessageBar intent="warning"><MessageBarBody>
          Yang diteruskan adalah event yang benar-benar dirender oleh Custom HTML overlay tersebut, bukan riwayat lama atau feed semua gift terpisah dari Tako. Membuat ulang kode akan langsung mencabut kode lama; ganti snippet di Tako agar penerusan berlanjut.
        </MessageBarBody></MessageBar>
        <Button appearance="primary" disabled={creatingTakoOverlayToken} onClick={() => void createTakoOverlayCode()}>
          {creatingTakoOverlayToken ? 'Membuat kode…' : integration.overlayTokenConfigured ? 'Buat ulang kode integrasi' : 'Buat kode integrasi'}
        </Button>
        {takoOverlayError && <MessageBar intent="error"><MessageBarBody>{takoOverlayError}</MessageBarBody></MessageBar>}
        {integration.overlayTokenConfigured && !takoOverlayHtml && <Caption1>Token integrasi sudah aktif. Jika snippet hilang, buat kode baru lalu segera ganti snippet di Tako karena kode sebelumnya tidak lagi berlaku.</Caption1>}
        {takoOverlayHtml && <Field label="Kode Custom HTML untuk Tako" hint="Salin seluruh kode ini dan tempel ke pengaturan Custom HTML overlay Tako. Simpan/publikasikan overlay agar event berikutnya masuk ke antrean.">
          <textarea aria-label="Kode Custom HTML untuk Tako" className="live-link-paste" readOnly value={takoOverlayHtml} />
          <Button appearance="secondary" onClick={() => void navigator.clipboard.writeText(takoOverlayHtml)}>Salin kode integrasi</Button>
        </Field>}
      </section>
      <div>
        <Caption1 className="live-section-kicker">TAKO / OPEN API</Caption1>
        <h2>Callback API Key Tako</h2>
        <p>Callback ini hanya berlaku untuk pembayaran yang dibuat melalui API Key tersebut. Hadiah biasa yang masuk ke akun atau overlay Tako tidak otomatis masuk ke Allert.</p>
      </div>
      <Switch checked={integration.enabled} label="Aktifkan callback API Key Tako" onChange={(_, data) => setIntegration({ enabled: data.checked })} />
      <div className="live-settings-grid">
        <Field label="Dokumentasi API / OpenAPI Tako (opsional)" hint="Isi hanya link dokumentasi API, satu link per baris. Bukan link overlay atau webhook.">
          <textarea
            className="live-link-paste"
            value={integration.apiUrl}
            placeholder={'https://tako.id/openapi\nhttps://tako.id/docs/callback'}
            onChange={(event) => setIntegration({ apiUrl: event.target.value })}
          />
        </Field>
        {takoOverlayInApiUrl && <div className="live-integration-warning" role="alert">
          Link overlay alert bukan koneksi gift dan tidak akan mengirim transaksi ke dashboard. Simpan link itu di kolom Link overlay alert Tako. Untuk menerima gift, pasang URL webhook Allert di atas sebagai Callback URL dan token webhook sebagai Callback Secret pada API Key Tako yang digunakan untuk pembayaran. Hanya pembayaran sukses melalui API Key tersebut yang mengirim callback.
        </div>}
        <Field label="URL callback Allert Live" hint="Masukkan sebagai Callback URL pada API Key Tako yang membuat pembayaran.">
          <div className="live-copy-field">
            <Input readOnly value={integration.webhookUrl} />
            <Button appearance="secondary" onClick={() => void navigator.clipboard.writeText(integration.webhookUrl)}>Copy</Button>
          </div>
        </Field>
        <Field label="Link overlay alert Tako" hint="Simpan link overlay Tako di sini agar mudah dibuka atau disalin.">
          <div className="live-copy-field">
            <Input aria-label="Link overlay alert Tako" type="url" value={integration.overlayUrl}
              placeholder="Tempel link overlay alert Tako"
              onChange={(_, data) => setIntegration({ overlayUrl: data.value })} />
            {takoOverlayUrl && <Button appearance="secondary" onClick={() => void navigator.clipboard.writeText(takoOverlayUrl)}>Copy</Button>}
          </div>
          {integration.overlayUrl.trim() && <Button appearance="subtle" aria-label="Hapus link overlay Tako"
            onClick={() => setIntegration({ overlayUrl: '' })}>Hapus link</Button>}
          {takoOverlayUrl && <a className="live-tako-overlay-link" href={takoOverlayUrl} target="_blank" rel="noreferrer">Buka overlay Tako ↗</a>}
        </Field>
        <Field label="Callback Secret Tako" hint="Gunakan Callback Secret API Key yang sama. Ini bukan API Key Tako. Secret tidak akan ditampilkan kembali setelah disimpan.">
          <div className="live-copy-field">
            <Input
              type="password"
              autoComplete="new-password"
              value={integration.webhookToken}
              placeholder={integration.webhookTokenConfigured ? 'Callback Secret tersimpan; kosongkan untuk tetap memakai secret ini' : 'Masukkan Callback Secret Tako'}
              onChange={(_, data) => setIntegration({ webhookToken: data.value, clearWebhookToken: false })}
            />
            {integration.webhookTokenConfigured && <Button appearance="subtle" onClick={() => setIntegration({
              webhookToken: '', webhookTokenConfigured: false, clearWebhookToken: true
            })}>Hapus token</Button>}
          </div>
        </Field>
      </div>
      <section className="live-tako-overlay-setup" aria-label="Set up Live Stream Overlay">
        <div>
          <Caption1 className="live-section-kicker">SET UP LIVE STREAM OVERLAY</Caption1>
          <h3>Overlay Tako untuk live stream</h3>
          <p>Pilih overlay yang ingin digunakan, lalu salin tautannya sebagai Browser Source di aplikasi streaming.</p>
        </div>
        <div className="live-tako-overlay-grid">
          {takoLiveOverlays.map(({ label, url }) => <article className="live-tako-overlay-item" key={label}>
            <strong>{label}</strong>
            <Input aria-label={`URL overlay ${label}`} readOnly value={url} />
            <div>
              <Button appearance="secondary" size="small" onClick={() => void navigator.clipboard.writeText(url)}>Salin URL</Button>
              <a href={url} target="_blank" rel="noreferrer">Buka di Tako ↗</a>
            </div>
          </article>)}
        </div>
      </section>
      <Caption1 className="live-integration-note">
        Callback payment.success hanya mencatat pembayaran yang dibuat lewat API Key tersebut dan memiliki relatedGiftId. Ini bukan feed semua hadiah yang diterima akun kreator. Link overlay alert Tako hanya menampilkan visual overlay dan tidak mengisi riwayat Allert.
      </Caption1>
    </div>
    <div className="live-settings-footer"><div>
      <Caption1>Changes apply to the live overlay and the public display.</Caption1>
      <a className="live-overlay-link" href={routes.theme}>Pengaturan Tema ↗</a>
      {publicOverlayLink && <div className="live-copy-field">
        <Input aria-label="Public gift message display link" readOnly value={publicOverlayLink} />
        <Button appearance="secondary" onClick={() => void navigator.clipboard.writeText(publicOverlayLink)}>Copy link</Button>
      </div>}
    </div><Button appearance="primary" onClick={onSave}>Save settings</Button></div>
  </Card>;
}

function ThemePanel({ themeId, setTheme, customTheme, setCustomTheme, themeUploadStatus, onUploadBackground }: {
  themeId: LiveThemeId;
  setTheme: (theme: LiveThemeId) => void;
  customTheme: CustomTheme;
  setCustomTheme: (patch: Partial<CustomTheme>) => void;
  themeUploadStatus: string;
  onUploadBackground: (file: File) => void;
}) {
  return <Card className="live-panel live-settings">
    <div>
      <Caption1 className="live-section-kicker">WEB APPEARANCE</Caption1>
      <h2>Pilih tema tampilan</h2>
      <p>Tema tersimpan otomatis di browser ini. Pilih preset atau buat background, aksen, dan animasi sendiri.</p>
    </div>
    <div className="live-theme-grid">
      {themeOptions.map((option) => (
        <button
          type="button"
          key={option.id}
          className={`live-theme-option${themeId === option.id ? ' selected' : ''}`}
          onClick={() => setTheme(option.id)}
          style={{ '--theme-preview': option.accent } as CSSProperties}
        >
          <span className="live-theme-preview" />
          <strong>{option.name}</strong>
          {themeId === option.id && <Badge appearance="tint" color="success">Aktif</Badge>}
        </button>
      ))}
    </div>
    {themeId === 'custom' && (
      <div className="live-settings-grid">
        <Field label="Background (warna atau URL gambar)">
          <Input value={customTheme.background === uploadedBackgroundKey ? '' : customTheme.background} placeholder="#120f12 atau https://..." onChange={(_, data) => setCustomTheme({ background: data.value })} />
        </Field>
        <Field label="Upload gambar background" hint="PNG, JPG, atau WEBP · maksimal 10 MB">
          <input
            className="live-theme-upload"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) onUploadBackground(file);
              event.currentTarget.value = '';
            }}
          />
          {themeUploadStatus && <Caption1 role="status">{themeUploadStatus}</Caption1>}
        </Field>
        <Field label="Warna aksen utama">
          <Input type="color" value={customTheme.accent} onChange={(_, data) => setCustomTheme({ accent: data.value })} />
        </Field>
        <Field label="Animasi tema">
          <Select value={customTheme.animation} onChange={(_, data) => setCustomTheme({ animation: data.value as LiveAnimation })}>
            <option value="none">Tanpa animasi</option>
            <option value="fade">Fade lembut</option>
            <option value="float">Gerak mengambang</option>
            <option value="pulse">Pulse berdenyut</option>
          </Select>
        </Field>
      </div>
    )}
  </Card>;
}

function youtubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') return parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    return parsed.searchParams.get('v') ?? parsed.pathname.match(/^\/embed\/([^/]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function playNotificationChime(
  context: AudioContext,
  volume: number,
  preset: AlertNotificationSound = 'classic'
): void {
  const patterns: Record<Exclude<AlertNotificationSound, 'off'>, { notes: number[]; spacing: number; type: OscillatorType }> = {
    classic: { notes: [880], spacing: 0, type: 'sine' },
    double: { notes: [784, 1046], spacing: 0.12, type: 'sine' },
    sparkle: { notes: [1046, 1318, 1568], spacing: 0.09, type: 'sine' },
    soft: { notes: [587], spacing: 0, type: 'triangle' },
    'crink-bell': { notes: [1318, 1760, 2349, 1760], spacing: 0.055, type: 'sine' }
  };
  if (preset === 'off') return;
  const pattern = patterns[preset];
  const now = context.currentTime;
  pattern.notes.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const startsAt = now + index * pattern.spacing;
    oscillator.type = pattern.type;
    oscillator.frequency.setValueAtTime(frequency, startsAt);
    gain.gain.setValueAtTime(0.0001, startsAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume * 0.16), startsAt + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startsAt + 0.28);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startsAt);
    oscillator.stop(startsAt + 0.3);
  });
}

function OverlayView() {
  const [publicData, setPublicData] = useState<Awaited<ReturnType<typeof api.getPublicOverlayData>> | null>(null);
  const [visibleGifts, setVisibleGifts] = useState<GiftRecord[]>([]);
  const [overlayToken, setOverlayToken] = useState('');
  const [error, setError] = useState('');
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [youtubeVideo, setYoutubeVideo] = useState('');
  const [audioStatus, setAudioStatus] = useState('');
  const seenGiftIds = useRef<Set<string> | null>(null);
  const overlayTimers = useRef(new Map<string, number>());
  const speechInFlight = useRef(new Set<string>());
  const completedSpeechIds = useRef(new Set<string>());
  const pauseCancelledSpeechIds = useRef(new Set<string>());
  const audioEnabledRef = useRef(false);
  const audioContext = useRef<AudioContext | null>(null);
  const youtubeFrame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let active = true;
    let token = new URLSearchParams(window.location.search).get('share') ?? '';
    const showAlerts = (alerts: GiftRecord[]) => {
      const gift = alerts[0];
      if (!gift) return;
      overlayTimers.current.forEach((timeout) => window.clearTimeout(timeout));
      overlayTimers.current.clear();
      setVisibleGifts([gift]);
      const timer = window.setTimeout(() => {
        setVisibleGifts([]);
        overlayTimers.current.delete(gift.id);
      }, 8000);
      overlayTimers.current.set(gift.id, timer);
    };
    const load = async () => {
      try {
        if (!token) token = new URL(await api.getPublicOverlayLink()).searchParams.get('share') ?? '';
        if (!token) throw new Error('Public overlay link is missing.');
        const result = await api.getPublicOverlayData(token);
        if (active) {
          setOverlayToken(token);
          setPublicData(result);
          setError('');
          let unseen: GiftRecord[] = [];
          if (seenGiftIds.current === null) {
            seenGiftIds.current = new Set(result.gifts.map((gift) => gift.id));
            const initialManualAlerts = result.gifts.filter((gift) =>
              gift.id.startsWith('queue-play:') || gift.id.startsWith('queue-test:')
            ).slice(0, 3);
            if ((!result.speech.paused || result.overlay.mutedVisualAlerts) && initialManualAlerts.length) {
              showAlerts(initialManualAlerts);
            }
          } else {
            unseen = result.gifts.filter((gift) => !seenGiftIds.current?.has(gift.id));
            unseen.forEach((gift) => seenGiftIds.current?.add(gift.id));
            if ((!result.speech.paused || result.overlay.mutedVisualAlerts) && unseen.length) showAlerts(unseen);
            if (audioEnabledRef.current && audioContext.current) {
              const context = audioContext.current;
              unseen.forEach(() => {
                void context.resume()
                  .then(() => playNotificationChime(context, result.speech.volume / 100, result.alertMusic.notificationSound ?? 'classic'))
                  .catch(() => setAudioStatus('Nada notifikasi gagal diputar. Klik tes suara pada overlay untuk mengaktifkan audio.'));
              });
            }
          }

          if (result.speech.paused && speechInFlight.current.size && 'speechSynthesis' in window) {
            speechInFlight.current.forEach((id) => pauseCancelledSpeechIds.current.add(id));
            window.speechSynthesis.cancel();
            speechInFlight.current.clear();
          }

          if (!result.speech.paused && 'speechSynthesis' in window) {
            const queuedSpeech = result.gifts.filter((gift) => {
              const id = gift.speechId ?? gift.id;
              return gift.speechState === 'queued'
                && !speechInFlight.current.has(id)
                && !completedSpeechIds.current.has(id);
            });
            for (const gift of queuedSpeech.reverse()) {
              const speechId = gift.speechId ?? gift.id;
              speechInFlight.current.add(speechId);
              const utterance = new SpeechSynthesisUtterance(
                gift.id.startsWith('queue-test:')
                  ? 'Ini adalah tes alert.'
                  : `${gift.gifter} mengirim ${gift.gift}, senilai ${gift.amount.toLocaleString('id-ID')}. ${gift.message}`
              );
              utterance.lang = 'id-ID';
              utterance.rate = result.speech.rate;
              utterance.volume = Math.max(0, Math.min(1, result.speech.volume / 100));
              const preferredVoice = window.speechSynthesis.getVoices().find((voice) =>
                voice.lang.toLowerCase().startsWith('id') &&
                voice.name.toLowerCase().includes(result.speech.voice.split(' ').pop()?.toLowerCase() ?? '')
              );
              utterance.voice = preferredVoice ?? window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith('id')) ?? null;
              utterance.onerror = () => {
                if (pauseCancelledSpeechIds.current.delete(speechId)) return;
                setAudioStatus('Pesan gagal dibacakan. Periksa izin audio dan suara pada browser overlay.');
              };
              utterance.onend = () => {
                if (pauseCancelledSpeechIds.current.delete(speechId)) return;
                speechInFlight.current.delete(speechId);
                completedSpeechIds.current.add(speechId);
                if (gift.speechId) {
                  void api.markPublicOverlayGiftSpoken(token, gift.speechId).catch(() => {
                    setAudioStatus('Pesan sudah dibacakan, tetapi status riwayat belum tersimpan. Periksa koneksi lalu muat ulang overlay.');
                  });
                }
                const rule = result.alertMusic.rules.find((item) => item.giftName.trim().toLowerCase() === gift.gift.trim().toLowerCase());
                const track = rule && result.alertMusic.tracks.find((item) => item.id === rule.trackId);
                if (!track) return;
                if (track.source === 'youtube' && track.url) {
                  const id = youtubeVideoId(track.url);
                  if (id) setYoutubeVideo(id);
                  else setAudioStatus('Link YouTube tidak dapat diputar.');
                  return;
                }
                const player = new Audio(api.getPublicMusicUrl(token, track.id));
                player.volume = Math.max(0, Math.min(1, result.speech.volume / 100));
                void player.play().catch(() => setAudioStatus('Musik gagal diputar. Aktifkan suara pada halaman overlay.'));
              };
              window.speechSynthesis.speak(utterance);
            }
          }
        }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : 'Unable to load public gift messages.');
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
      overlayTimers.current.forEach((timeout) => window.clearTimeout(timeout));
      overlayTimers.current.clear();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      speechInFlight.current.clear();
      if (audioContext.current && audioContext.current.state !== 'closed') {
        void audioContext.current.close();
        audioContext.current = null;
      }
    };
  }, []);

  const appearance = publicData?.overlay?.appearance ?? { width: 560, textSize: 20, style: 'elegant' as const };
  const overlayPosition = publicData?.overlay?.position ?? 'bottom';
  return <main className={`live-overlay-document live-overlay-position-${overlayPosition}`} style={publicData?.wallpaperUrl ? { backgroundImage: `linear-gradient(rgba(12,9,12,.45), rgba(12,9,12,.7)), url("${publicData.wallpaperUrl}")` } : undefined}>
    {publicData && <button className="live-overlay-audio-enable" type="button" onClick={() => {
      try {
        if (!('speechSynthesis' in window)) {
          setAudioStatus('Browser overlay ini tidak mendukung pembacaan pesan otomatis.');
          return;
        }
        setAudioEnabled(true);
        audioEnabledRef.current = true;
        let audioUnavailable = false;
        try {
          const context = audioContext.current ?? new AudioContext();
          audioContext.current = context;
          void context.resume()
            .then(() => playNotificationChime(context, publicData.speech.volume / 100, publicData.alertMusic.notificationSound ?? 'classic'))
            .catch(() => setAudioStatus('Nada gagal diputar. Izinkan audio untuk Browser Source di aplikasi siaran.'));
        } catch {
          audioUnavailable = true;
        }
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
        const testSpeech = new SpeechSynthesisUtterance('Tes suara Allert. Pembacaan pesan sudah aktif.');
        testSpeech.lang = 'id-ID';
        testSpeech.rate = publicData.speech.rate;
        testSpeech.volume = Math.max(0, Math.min(1, publicData.speech.volume / 100));
        testSpeech.onerror = () => setAudioStatus('Teks gagal dibacakan. Izinkan audio untuk Browser Source di aplikasi siaran.');
        window.speechSynthesis.speak(testSpeech);
        setAudioStatus(audioUnavailable
          ? 'Tes teks dibacakan. Browser ini tidak mendukung nada notifikasi.'
          : publicData.speech.paused
          ? 'Tes suara aktif. Pembacaan gift dijeda; tekan Resume di dashboard untuk melanjutkan.'
          : 'Tes suara diputar. Alert dibacakan otomatis selama pembacaan tidak dijeda.');
      } catch (caught) {
        setAudioStatus(caught instanceof Error ? `Audio tidak dapat diaktifkan: ${caught.message}` : 'Audio tidak dapat diaktifkan di browser ini.');
      }
    }}>Tes suara</button>}
    {error && <div className="live-overlay-source">
      <p>{error}</p>
      {error.toLowerCase().includes('auth') && <div className="live-overlay-source-actions">
        <a href={signInRoute}>Masuk</a>
        <a href={createAccountRoute}>Buat akun</a>
      </div>}
    </div>}
    {!error && !publicData && <p className="live-overlay-source">Memuat tampilan publik…</p>}
    {publicData?.studioScene.enabled && overlayToken && <div
      className={`live-overlay-scene live-overlay-scene-${publicData.studioScene.animation}`}
      aria-label="Scene Studio Allert"
      style={{ filter: `brightness(${publicData.studioScene.filters.brightness}%) contrast(${publicData.studioScene.filters.contrast}%) saturate(${publicData.studioScene.filters.saturation}%)` }}
    >
      {publicData.studioScene.sources.filter((source) => source.enabled).map((source) => {
        if (source.type === 'video') {
          return <article className="live-overlay-scene-source" key={source.id}>
            <video
              src={api.getPublicStudioVideoUrl(overlayToken, source.videoId)}
              autoPlay
              loop
              playsInline
              muted={!audioEnabled || !publicData.studioScene.audioEnabled}
              volume={publicData.studioScene.videoVolume / 100}
              aria-label="Video dari scene Studio"
            />
          </article>;
        }
        if (source.type === 'tako-alert') {
          return publicData.takoOverlayUrl
            ? <article className="live-overlay-scene-source" key={source.id}>
              <iframe src={publicData.takoOverlayUrl} title="Alert Tako di scene Studio" referrerPolicy="no-referrer" />
            </article>
            : null;
        }
        return <article className="live-overlay-scene-source" key={source.id}>
          <iframe src={takoRunningTextUrl} title="Running Text di scene Studio" referrerPolicy="no-referrer" />
        </article>;
      })}
    </div>}
    {publicData?.speech.paused && <p className="live-overlay-audio-status" role="status">Pembacaan pesan dijeda. Tekan Resume pada dashboard untuk melanjutkan.</p>}
    {audioStatus && <p className="live-overlay-audio-status" role="status">{audioStatus}</p>}
    {youtubeVideo && <iframe
      ref={youtubeFrame}
      className="live-overlay-music-player"
      title="Musik alert YouTube"
      src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeVideo)}?autoplay=1&playsinline=1`}
      allow="autoplay; encrypted-media; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
    />}
    {visibleGifts.map((gift) => {
      const isTestAlert = gift.id.startsWith('queue-test:');
      return <article key={gift.id} className={`live-alert-card live-alert-style-${appearance.style}`} aria-label={isTestAlert ? 'Tes alert overlay' : 'Live gift alert'}
      style={{
        '--live-alert-width': `${appearance.width}px`,
        '--live-alert-font-size': `${appearance.textSize}px`
      } as CSSProperties}>
      {appearance.photoUrl
        ? <img className="live-alert-photo" src={appearance.photoUrl} alt="" />
        : <span className="live-overlay-avatar" aria-hidden="true">{gift.gifter.slice(0, 1).toUpperCase()}</span>}
      <div className="live-alert-content">
        <span className="live-alert-kicker">{isTestAlert ? 'Tes tampilan' : 'Gift alert'}</span>
        <h1>{isTestAlert ? 'Alert overlay berhasil ditampilkan' : <>{gift.gifter} sent <strong>{gift.amount.toLocaleString('id-ID')} {gift.gift}</strong></>}</h1>
        {isTestAlert ? <p>Ini hanya pratinjau dan tidak menambah gift atau total.</p> : gift.message && <p>“{gift.message}”</p>}
      </div>
    </article>;
    })}
    {publicData?.publicMessage && <p className="live-public-message">{publicData.publicMessage}</p>}
    {!error && publicData && visibleGifts.length === 0 && !publicData.publicMessage && <p className="live-overlay-source">Menunggu pesan gift masuk.</p>}
  </main>;
}
