import { createHash, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { createPostgresServices } from '../src/services/postgresRegistry.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const pools: Pool[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

describe('PostgreSQL service registry', () => {
  it.skipIf(!databaseUrl)('persists sessions, settings, gifts, queue state, and overlay links', async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    pools.push(pool);
    const services = createPostgresServices(databaseUrl, pool);
    const email = `postgres-${randomUUID()}@example.com`;
    const accountId = randomUUID();

    try {
      await pool.query(
        'INSERT INTO accounts (id, email, role) VALUES ($1, $2, $3)',
        [accountId, email, 'user']
      );
      await pool.query(
        `INSERT INTO otp_records (email, code_hash, expires_at)
         VALUES ($1, $2, now() + interval '10 minutes')`,
        [email, createHash('sha256').update('731984').digest('hex')]
      );

      const { session, user } = await services.auth.verifyOtp(email, '731984');
      expect(await services.auth.authenticate(session)).toEqual(user);

      const currentSettings = await services.settings.get(accountId);
      await services.settings.update(accountId, {
        ...currentSettings,
        overlay: {
          ...currentSettings.overlay,
          wallpaperUrl: 'https://example.com/wallpaper.jpg',
          publicMessage: 'Welcome',
          appearance: { width: 720, textSize: 24, style: 'glass' }
        },
        integration: {
          ...currentSettings.integration!,
          overlayUrl: 'https://tako.id/overlay/alert?overlay_key=test-key',
          takoEventForwardingEnabled: false
        }
      });
      expect((await services.settings.get(accountId)).overlay.appearance).toEqual({
        width: 720, textSize: 24, style: 'glass'
      });
      expect((await services.settings.get(accountId)).integration?.overlayUrl)
        .toBe('https://tako.id/overlay/alert?overlay_key=test-key');
      expect((await services.settings.get(accountId)).integration?.takoEventForwardingEnabled).toBe(false);

      const gift = await services.gifts.receive(accountId, {
        gifterName: 'Database tester',
        amount: 25,
        message: 'Hello'
      });
      expect((await services.gifts.history(accountId, 10)).gifts).toMatchObject([
        { id: gift.id, gifter: 'Database tester', amount: 25 }
      ]);
      const queue = await services.queue.list(accountId);
      expect(queue.items).toHaveLength(1);
      await services.queue.update(accountId, queue.items[0].id, 'mark_read');
      expect((await services.queue.list(accountId)).items[0].state).toBe('played');
      const archivedGift = await services.gifts.archiveImport(accountId, {
        gifterName: 'Tri',
        giftName: 'Hadiah Tako',
        amount: 1000,
        message: 'Hallo semua',
        timestamp: '2026-12-30T11:39:00.000Z'
      });
      expect((await services.gifts.history(accountId, 10)).gifts).toEqual(
        expect.arrayContaining([expect.objectContaining({
          id: archivedGift.id, overlayVisible: false, speechState: 'played'
        })])
      );
      expect((await services.queue.list(accountId)).items).toHaveLength(1);

      const token = await services.publicOverlay.getToken(accountId);
      await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({
        wallpaperUrl: 'https://example.com/wallpaper.jpg',
        publicMessage: 'Welcome',
        overlay: { appearance: { width: 720, textSize: 24, style: 'glass' } },
        gifts: [{ id: gift.id, gifter: 'Database tester' }]
      });
      await services.gifts.setOverlayVisibility(accountId, gift.id, false);
      await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({ gifts: [] });
      await services.gifts.setOverlayVisibility(accountId, gift.id, true);
      await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({
        gifts: [{ id: `${gift.id}:1`, gifter: 'Database tester' }]
      });
      await services.gifts.replay(accountId, gift.id);
      await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({
        gifts: [{ id: `${gift.id}:2`, gifter: 'Database tester' }]
      });
      const queueItem = (await services.queue.list(accountId)).items[0];
      await services.queue.playToOverlay(accountId, queueItem.id);
      await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({
        gifts: expect.arrayContaining([
          expect.objectContaining({
            id: expect.stringMatching(/^queue-play:/),
            gifter: 'Database tester'
          })
        ])
      });
      const testAlert = await services.queue.testToOverlay(accountId);
      await expect(services.publicOverlay.getData(token)).resolves.toMatchObject({
        gifts: expect.arrayContaining([
          expect.objectContaining({
            id: testAlert.id,
            gifter: 'Allert',
            gift: 'Test alert'
          })
        ])
      });
      await expect(services.gifts.today(accountId)).resolves.toMatchObject({ total: 25, giftCount: 1 });
      await expect(services.healthCheck()).resolves.toEqual({ database: true, storage: true });
    } finally {
      await pool.query('DELETE FROM accounts WHERE id = $1', [accountId]);
    }
  });
});
