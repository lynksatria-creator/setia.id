import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { getServices } from '../src/services/registry.js';

async function createVerifiedAccount(email: string) {
  await getServices().auth.register('Test creator', email, 'correct-horse-battery');
  return getServices().auth.verifyOtp(email, '123456');
}

describe('development service registry', () => {
  it('registers with a verified email and supports password and OTP sign-in', async () => {
    const email = `test-${crypto.randomUUID()}@example.com`;
    await expect(getServices().auth.register('Test creator', email, 'correct-horse-battery')).resolves.toEqual({
      expiresInSeconds: 600,
      delivery: 'development-console'
    });

    const result = await getServices().auth.verifyOtp(email, '123456');
    expect(result.session).toBeTruthy();
    expect(result.user).toMatchObject({ name: 'Test creator', email });
    await expect(getServices().settings.get(result.user.id)).resolves.toMatchObject({ incomingPaused: false });
    await expect(getServices().auth.authenticate(result.session)).resolves.toEqual(result.user);
    await expect(getServices().auth.verifyOtp(email, '123456')).rejects.toMatchObject({ statusCode: 401 });
    await expect(getServices().auth.login(email, 'correct-horse-battery')).resolves.toMatchObject({ user: result.user });
    await expect(getServices().auth.login(email, 'incorrect-password')).rejects.toMatchObject({ statusCode: 401 });
    await getServices().auth.requestOtp(email);
    await expect(getServices().auth.verifyOtp(email, '123456')).resolves.toMatchObject({ user: result.user });
    await expect(getServices().auth.register('Another creator', email, 'another-password'))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it('does not create accounts through OTP sign-in for an unregistered email', async () => {
    const email = `unregistered-${crypto.randomUUID()}@example.com`;
    await getServices().auth.requestOtp(email);
    await expect(getServices().auth.verifyOtp(email, '123456')).rejects.toMatchObject({ statusCode: 401 });
  });

  it('temporarily blocks password login after repeated failures', async () => {
    const email = `locked-${crypto.randomUUID()}@example.com`;
    await createVerifiedAccount(email);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(getServices().auth.login(email, 'incorrect-password')).rejects.toMatchObject({ statusCode: 401 });
    }
    await expect(getServices().auth.login(email, 'incorrect-password')).rejects.toMatchObject({ statusCode: 429 });
    await expect(getServices().auth.login(email, 'correct-horse-battery')).rejects.toMatchObject({ statusCode: 429 });
  });

  it('activates a free trial immediately and a paid subscription only after a verified notification', async () => {
    const email = `subscriber-${crypto.randomUUID()}@example.com`;
    const { user } = await createVerifiedAccount(email);

    const freeTrial = await getServices().subscriptions.select(user, 'free_trial');
    expect(freeTrial.checkoutRequired).toBe(false);
    expect(freeTrial.subscription.status).toBe('active');
    expect(Date.parse(freeTrial.subscription.expiresAt!) - Date.parse(freeTrial.subscription.startsAt!)).toBe(7 * 86400000);
    await expect(getServices().subscriptions.select(user, 'free_trial')).rejects.toMatchObject({ statusCode: 409 });

    const paid = await getServices().subscriptions.select(user, 'monthly');
    expect(paid.checkoutRequired).toBe(true);
    const repeatedSelection = await getServices().subscriptions.select(user, 'monthly');
    expect(repeatedSelection.subscription.id).toBe(paid.subscription.id);
    await expect(getServices().subscriptions.current(user)).resolves.toMatchObject({
      subscriptionId: paid.subscription.id,
      status: 'pending'
    });
    const checkout = await getServices().subscriptions.checkout(user, paid.subscription.id);
    expect(checkout.orderId.length).toBeLessThanOrEqual(50);
    await expect(getServices().subscriptions.checkout(user, paid.subscription.id)).resolves.toEqual(checkout);
    await expect(getServices().subscriptions.notify({
      order_id: checkout.orderId, status_code: '200', gross_amount: '90000',
      signature_key: 'invalid', transaction_status: 'settlement'
    })).rejects.toMatchObject({ statusCode: 401 });
    expect(paid.subscription.status).toBe('pending');

    const notification = {
      order_id: checkout.orderId, status_code: '200', gross_amount: '90000',
      signature_key: 'development-signature', transaction_status: 'settlement'
    };
    await getServices().subscriptions.notify(notification);
    await getServices().subscriptions.notify(notification);
    expect(paid.subscription.status).toBe('active');
  });

  it('reports the automatically initialized in-memory development adapters healthy', async () => {
    const health = await getServices().healthCheck();
    expect(health.database).toBe(true);
    expect(health.storage).toBe(true);
  });

  it('keeps gift and settings data isolated between authenticated accounts', async () => {
    const firstEmail = `first-${crypto.randomUUID()}@example.com`;
    const secondEmail = `second-${crypto.randomUUID()}@example.com`;
    const first = await createVerifiedAccount(firstEmail);
    const second = await createVerifiedAccount(secondEmail);

    const gift = await getServices().gifts.receive(first.user.id, {
      gifterName: 'Creator fan', amount: 10, message: 'Hello'
    });
    expect((await getServices().gifts.history(first.user.id, 10)).gifts).toHaveLength(1);
    expect((await getServices().gifts.history(second.user.id, 10)).gifts).toHaveLength(0);
    await expect(getServices().gifts.replay(second.user.id, gift.id)).rejects.toMatchObject({ statusCode: 404 });

    const updated = { ...(await getServices().settings.get(first.user.id)), voice: 'Test voice' };
    await getServices().settings.update(first.user.id, updated);
    expect((await getServices().settings.get(second.user.id)).voice).not.toBe('Test voice');
  });

  it('shares the account public gift view across separate sessions', async () => {
    const email = `public-view-${crypto.randomUUID()}@example.com`;
    const firstDevice = await createVerifiedAccount(email);
    await getServices().auth.requestOtp(email);
    const secondDevice = await getServices().auth.verifyOtp(email, '123456');

    expect(secondDevice.user.id).toBe(firstDevice.user.id);
    const settings = await getServices().settings.get(firstDevice.user.id);
    await getServices().settings.update(firstDevice.user.id, {
      ...settings,
      overlay: {
        ...settings.overlay,
        wallpaperUrl: 'https://example.com/background.jpg',
        publicMessage: 'Welcome to my live stream'
      }
    });
    const gift = await getServices().gifts.receive(secondDevice.user.id, {
      gifterName: 'Public viewer',
      amount: 25,
      message: 'Hello from another device'
    });

    const token = await getServices().publicOverlay.getToken(firstDevice.user.id);
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      wallpaperUrl: 'https://example.com/background.jpg',
      publicMessage: 'Welcome to my live stream',
      gifts: [{ gifter: 'Public viewer', message: 'Hello from another device' }]
    });

    await getServices().gifts.setOverlayVisibility(firstDevice.user.id, gift.id, false);
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({ gifts: [] });

    await getServices().gifts.setOverlayVisibility(firstDevice.user.id, gift.id, true);
    const visibleAgain = await getServices().publicOverlay.getData(token);
    expect(visibleAgain.gifts[0].id).toBe(`${gift.id}:1`);

    await getServices().gifts.replay(firstDevice.user.id, gift.id);
    const replayed = await getServices().publicOverlay.getData(token);
    expect(replayed.gifts[0].id).toBe(`${gift.id}:2`);
  });

  it('plays a selected queue item on the overlay without adding another gift record', async () => {
    const email = `queue-overlay-${crypto.randomUUID()}@example.com`;
    const { user } = await createVerifiedAccount(email);
    const gift = await getServices().gifts.receive(user.id, {
      gifterName: 'Overlay tester',
      giftName: 'Rose',
      amount: 10,
      message: 'Thank you'
    });
    const queueItem = (await getServices().queue.list(user.id)).items[0];
    const token = await getServices().publicOverlay.getToken(user.id);

    const played = await getServices().queue.playToOverlay(user.id, queueItem.id);

    expect(played).toMatchObject({ gifter: 'Overlay tester', gift: 'Rose', overlayVisible: true });
    await expect(getServices().gifts.history(user.id, 10)).resolves.toMatchObject({
      gifts: [{ id: gift.id }]
    });
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      gifts: expect.arrayContaining([expect.objectContaining({
        id: expect.stringMatching(/^queue-play:/),
        gifter: 'Overlay tester',
        gift: 'Rose'
      })])
    });
  });

  it('sends an overlay test alert without adding a gift to history or totals', async () => {
    const email = `queue-test-overlay-${crypto.randomUUID()}@example.com`;
    const { user } = await createVerifiedAccount(email);
    const token = await getServices().publicOverlay.getToken(user.id);

    const testAlert = await getServices().queue.testToOverlay(user.id);

    expect(testAlert).toMatchObject({
      id: expect.stringMatching(/^queue-test:/),
      gifter: 'Allert',
      gift: 'Test alert',
      amount: 0
    });
    await expect(getServices().gifts.history(user.id, 10)).resolves.toMatchObject({ gifts: [] });
    await expect(getServices().gifts.today(user.id)).resolves.toMatchObject({ total: 0, giftCount: 0 });
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      gifts: [expect.objectContaining({ id: testAlert.id, gifter: 'Allert', gift: 'Test alert' })]
    });
  });

  it('stores alert music per account and exposes only configured tracks through that account overlay', async () => {
    const email = `music-${crypto.randomUUID()}@example.com`;
    const { user } = await createVerifiedAccount(email);
    const trackBytes = Buffer.from('audio test');
    const track = await getServices().audio.upload(user.id, {
      name: 'Alert tone.mp3',
      contentType: 'audio/mpeg',
      contentBase64: trackBytes.toString('base64')
    });
    const settings = await getServices().settings.get(user.id);
    await getServices().settings.update(user.id, {
      ...settings,
      alertMusic: {
        tracks: [track],
        rules: [{ giftName: 'Rose', trackId: track.id }]
      }
    });

    const token = await getServices().publicOverlay.getToken(user.id);
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      alertMusic: { tracks: [track], rules: [{ giftName: 'Rose', trackId: track.id }] }
    });
    await expect(getServices().publicOverlay.getMusicTrack(token, track.id)).resolves.toEqual({
      contentType: 'audio/mpeg',
      data: trackBytes
    });
    await expect(getServices().publicOverlay.getMusicTrack(token, crypto.randomUUID())).rejects.toMatchObject({ statusCode: 404 });
  });

  it('stores studio videos per account and enforces ownership for playback and deletion', async () => {
    const first = await createVerifiedAccount(`studio-video-${crypto.randomUUID()}@example.com`);
    const second = await createVerifiedAccount(`studio-video-${crypto.randomUUID()}@example.com`);
    const videoBytes = Buffer.from('video bytes');
    const clip = await getServices().videos.upload(first.user.id, {
      name: 'intro.mp4',
      contentType: 'video/mp4',
      contentBase64: videoBytes.toString('base64')
    });

    await expect(getServices().videos.list(first.user.id)).resolves.toEqual([clip]);
    await expect(getServices().videos.list(second.user.id)).resolves.toEqual([]);
    await expect(getServices().videos.read(first.user.id, clip.id)).resolves.toEqual({ clip, data: videoBytes });
    await expect(getServices().videos.read(second.user.id, clip.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(getServices().videos.remove(second.user.id, clip.id)).rejects.toMatchObject({ statusCode: 404 });
    const token = await getServices().publicOverlay.getToken(first.user.id);
    const settings = await getServices().settings.get(first.user.id);
    const publishedSettings = await getServices().settings.update(first.user.id, {
      ...settings,
      studioScene: {
        enabled: true,
        sources: [{ id: crypto.randomUUID(), type: 'video', videoId: clip.id, enabled: true }],
        animation: 'fade',
        audioEnabled: false,
        videoVolume: 70
      }
    });
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      studioScene: publishedSettings.studioScene
    });
    await expect(getServices().publicOverlay.getStudioVideo(token, clip.id)).resolves.toEqual({
      contentType: 'video/mp4',
      data: videoBytes
    });
    await expect(getServices().publicOverlay.getStudioVideo(
      await getServices().publicOverlay.getToken(second.user.id), clip.id
    )).rejects.toMatchObject({ statusCode: 404 });
    await getServices().settings.update(first.user.id, {
      ...publishedSettings,
      studioScene: { ...publishedSettings.studioScene, enabled: false }
    });
    await expect(getServices().publicOverlay.getStudioVideo(token, clip.id)).rejects.toMatchObject({ statusCode: 404 });
    await getServices().videos.remove(first.user.id, clip.id);
    await expect(getServices().videos.read(first.user.id, clip.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('keeps Tako webhook tokens private and validates signatures only while enabled', async () => {
    const email = `tako-${crypto.randomUUID()}@example.com`;
    const { user } = await createVerifiedAccount(email);
    const secret = `webhook-${crypto.randomUUID()}`;
    const body = JSON.stringify({ gifterName: 'Tako viewer', amount: 3 });
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    const settings = await getServices().settings.get(user.id);
    const configured = await getServices().settings.update(user.id, {
      ...settings,
      integration: {
        ...settings.integration!,
        enabled: true,
        webhookToken: secret,
        clearWebhookToken: false
      }
    });

    expect(configured.integration).toMatchObject({ webhookToken: '', webhookTokenConfigured: true });
    await expect(getServices().settings.verifyTakoWebhookSignature(user.id, body, signature)).resolves.toBeUndefined();
    await expect(getServices().settings.verifyTakoWebhookSignature(user.id, body, '0'.repeat(64)))
      .rejects.toMatchObject({ statusCode: 401 });

    const savedWithoutNewSecret = await getServices().settings.update(user.id, configured);
    expect(savedWithoutNewSecret.integration?.webhookTokenConfigured).toBe(true);
    await expect(getServices().settings.verifyTakoWebhookSignature(user.id, body, signature)).resolves.toBeUndefined();

    const cleared = await getServices().settings.update(user.id, {
      ...savedWithoutNewSecret,
      integration: {
        ...savedWithoutNewSecret.integration!,
        clearWebhookToken: true
      }
    });
    expect(cleared.integration?.webhookTokenConfigured).toBe(false);
    await expect(getServices().settings.verifyTakoWebhookSignature(user.id, body, signature))
      .rejects.toMatchObject({ statusCode: 401 });
  });

  it('forwards Tako overlay events into only the matching account queue', async () => {
    const { user } = await createVerifiedAccount(`tako-overlay-${crypto.randomUUID()}@example.com`);
    const token = await getServices().settings.createTakoOverlayToken(user.id);
    expect(token).toMatch(/^[\da-z_-]{43}$/i);
    await expect(getServices().settings.get(user.id)).resolves.toMatchObject({
      integration: { overlayTokenConfigured: true, takoEventForwardingEnabled: true }
    });
    await expect(getServices().settings.verifyTakoOverlayToken(user.id, token)).resolves.toBeUndefined();
    await expect(getServices().settings.verifyTakoOverlayToken(user.id, 'invalid-token'))
      .rejects.toMatchObject({ statusCode: 401 });

    const event = await getServices().gifts.receive(user.id, {
      gifterName: 'Tako viewer',
      giftName: 'Tako alert',
      message: 'Terima kasih!',
      amount: 1000,
      timestamp: '2026-12-30T08:00:00.000Z'
    });
    await expect(getServices().queue.list(user.id)).resolves.toMatchObject({
      items: [expect.objectContaining({
        gifter: 'Tako viewer',
        gift: 'Tako alert',
        amount: 1000,
        text: 'Terima kasih!',
        state: 'queued'
      })]
    });

    const rotatedToken = await getServices().settings.createTakoOverlayToken(user.id);
    await expect(getServices().settings.verifyTakoOverlayToken(user.id, token))
      .rejects.toMatchObject({ statusCode: 401 });
    await expect(getServices().settings.verifyTakoOverlayToken(user.id, rotatedToken)).resolves.toBeUndefined();
    await expect(getServices().queue.list('another-account')).resolves.toMatchObject({ items: [] });
    expect(event.gifter).toBe('Tako viewer');
  });

  it('imports historical Tako gifts into the archive without auto-playing or queueing them', async () => {
    const { user } = await createVerifiedAccount(`tako-archive-${crypto.randomUUID()}@example.com`);
    const services = getServices();
    const archivedGift = await services.gifts.archiveImport(user.id, {
      gifterName: 'Tri',
      giftName: 'Hadiah Tako',
      amount: 1000,
      message: 'Hallo semua',
      timestamp: '2026-12-30T11:39:00.000Z'
    });
    const token = await services.publicOverlay.getToken(user.id);

    expect(archivedGift).toMatchObject({ gifter: 'Tri', speechState: 'played', overlayVisible: false });
    await expect(services.gifts.history(user.id, 10)).resolves.toMatchObject({
      gifts: [expect.objectContaining({ id: archivedGift.id, message: 'Hallo semua' })]
    });
    await expect(services.queue.list(user.id)).resolves.toMatchObject({ items: [] });
    await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({ gifts: [] });

    await services.gifts.replay(user.id, archivedGift.id);
    await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({
      gifts: [expect.objectContaining({ speechId: archivedGift.id, gifter: 'Tri' })]
    });
  });

  it('marks a gift as played only after the overlay finishes speaking it', async () => {
    const { user } = await createVerifiedAccount(`spoken-${crypto.randomUUID()}@example.com`);
    const gift = await getServices().gifts.receive(user.id, {
      gifterName: 'Viewer',
      giftName: 'Rose',
      amount: 5,
      message: 'Thank you'
    });
    const token = await getServices().publicOverlay.getToken(user.id);
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      gifts: [expect.objectContaining({ speechId: gift.id, speechState: 'queued' })]
    });

    await expect(getServices().publicOverlay.markGiftSpoken(token, gift.id)).resolves.toBe(true);
    await expect(getServices().publicOverlay.markGiftSpoken(token, gift.id)).resolves.toBe(false);
    await expect(getServices().gifts.history(user.id, 10)).resolves.toMatchObject({
      gifts: [expect.objectContaining({ id: gift.id, speechState: 'played' })]
    });
    await expect(getServices().queue.list(user.id)).resolves.toMatchObject({
      items: [expect.objectContaining({ state: 'played' })]
    });

    await getServices().gifts.replay(user.id, gift.id);
    await expect(getServices().publicOverlay.getData(token)).resolves.toMatchObject({
      gifts: [expect.objectContaining({ speechState: 'queued' })]
    });
  });
});
