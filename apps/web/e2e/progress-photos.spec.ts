import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';
import { COACH_PASSWORD, deleteCoach, newCoachWithClient, signInAs } from './assign-helpers';
import { WEB_URL, serviceClient, vouchForSession } from './helpers';

// Progress photos on the client's Metrics tab (coach, read-only). Each test seeds its own coach, client and photos
// (service role), so tests can run side by side. PROGRESS_SHOTS=<dir> also saves screenshots (Light and Dark, 390/820/1280).
const admin = serviceClient();
const BEFORE = readFileSync(join(__dirname, 'fixtures', 'progress-before.jpg'));
const NOW = readFileSync(join(__dirname, 'fixtures', 'progress-now.jpg'));
const SHOTS = process.env.PROGRESS_SHOTS;
const SIZES = [
  { name: '390', width: 390, height: 844 },
  { name: '820', width: 820, height: 1180 },
  { name: '1280', width: 1280, height: 900 },
];

type Setup = Awaited<ReturnType<typeof newCoachWithClient>>;
const made: Setup[] = [];
const files: string[] = [];
test.afterAll(async () => {
  if (files.length) await admin.storage.from('progress-photos').remove(files);
  for (const c of made) await deleteCoach(admin, c);
});

async function setup(tag: string): Promise<Setup> {
  const c = await newCoachWithClient(admin, tag);
  made.push(c);
  return c;
}

async function consent(c: Setup) {
  const r = await admin.from('progress_photo_consents').insert({ workspace_id: c.workspaceId, client_id: c.clientId });
  if (r.error) throw r.error;
}

/** One photo: the file (and its thumbnail) in storage, then the row, as the client's phone does. */
async function photo(c: Setup, day: string, angle: 'front' | 'side' | 'back', bytes: Buffer) {
  const id = crypto.randomUUID();
  const photoPath = `${c.workspaceId}/${c.clientId}/${id}.jpg`;
  const thumbPath = `${c.workspaceId}/${c.clientId}/${id}-thumb.jpg`;
  for (const p of [photoPath, thumbPath]) {
    files.push(p);
    const up = await admin.storage.from('progress-photos').upload(p, bytes, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
  }
  const row = await admin.from('progress_photos').insert({
    id,
    workspace_id: c.workspaceId,
    client_id: c.clientId,
    angle,
    taken_at: `${day}T08:00:00Z`,
    taken_on: day,
    photo_path: photoPath,
    thumb_path: thumbPath,
    photo_bytes: bytes.length,
    thumb_bytes: bytes.length,
    consented_at: new Date().toISOString(),
  });
  if (row.error) throw row.error;
  return { id, photoPath };
}

/** The coach's own database session, outside the browser, vouched for as the website does after two-step. */
async function coachApi(c: Setup) {
  const api = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const signedIn = await api.auth.signInWithPassword({ email: c.email, password: COACH_PASSWORD });
  expect(signedIn.error).toBeNull();
  await vouchForSession(api);
  return api;
}

const section = (page: Page) => page.getByTestId('progress-photos');
let look: 'light' | 'dark' = 'dark';
/** Signs in (the form and its Cloudflare check are slow on a busy runner: once per test, never per size or theme). */
async function signIn(page: Page, c: Setup) {
  await signInAs(page, c.email);
}
/** Opens the client's Metrics tab in the current theme (the coach site is Dark unless the cookie says Light). */
async function open(page: Page, c: Setup) {
  await page.context().addCookies([{ name: 'ct-theme', value: look, url: WEB_URL }]);
  await page.goto(`/clients/${c.clientId}/metrics`);
}
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  if ((await section(page).count()) > 0) await section(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

test('two check-ins side by side, front, side and back, through short-lived private links', async ({ page }) => {
  test.setTimeout(120_000);
  const c = await setup('Photos');
  await consent(c);
  await photo(c, '2026-10-01', 'front', BEFORE);
  await photo(c, '2026-10-01', 'side', BEFORE);
  await photo(c, '2026-10-01', 'back', BEFORE);
  await photo(c, '2026-11-15', 'front', NOW);
  await photo(c, '2026-11-15', 'side', NOW);
  await photo(c, '2026-12-10', 'front', NOW);
  await photo(c, '2026-12-10', 'side', NOW);

  const signedRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/storage/v1/')) signedRequests.push(r.url());
  });
  await signIn(page, c);
  for (look of ['dark', 'light'] as const) {
    for (const size of SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await open(page, c);
      const s = section(page);
      await expect(s.getByRole('heading', { name: 'Progress photos' })).toBeVisible();
      // Oldest and newest by default: the first has all three angles, the newest has no back photo.
      await expect(s.getByLabel('Before')).toHaveValue('2026-10-01');
      await expect(s.getByLabel('Now')).toHaveValue('2026-12-10');
      await expect(s.getByRole('img', { name: 'Front, 1 Oct 2026' })).toBeVisible();
      await expect(s.getByRole('img', { name: 'Back, 1 Oct 2026' })).toBeVisible();
      await expect(s.getByRole('img', { name: 'Front, 10 Dec 2026' })).toBeVisible();
      await expect(s.getByRole('img', { name: 'Side, 10 Dec 2026' })).toBeVisible();
      await expect(s.getByTestId('photos-back').getByText('No photo')).toBeVisible();
      await expect.poll(() => s.locator('img').evaluateAll((l) => l.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
      // No sideways page scroll.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await shot(page, `${look}-${size.name}-compare`);
    }
  }

  // Changing a day swaps the pictures.
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, c);
  const s = section(page);
  await s.getByLabel('Now').selectOption('2026-11-15');
  await expect(s.getByRole('img', { name: 'Side, 15 Nov 2026' })).toBeVisible();
  await expect(s.getByRole('img', { name: 'Front, 10 Dec 2026' })).toHaveCount(0);

  // Private, signed, short-lived: never a public link, and no way to change or download a photo.
  const imgs = await s.locator('img').evaluateAll((l) => l.map((i) => (i as HTMLImageElement).src));
  expect(imgs.length).toBeGreaterThan(0);
  for (const src of imgs) {
    expect(src).toContain('/storage/v1/object/sign/progress-photos/');
    expect(src).toContain('token=');
    expect(src).not.toContain('/object/public/');
  }
  expect(signedRequests.every((u) => !u.includes('/object/public/'))).toBe(true);
  await expect(s.getByRole('button')).toHaveCount(0);
  await expect(s.getByRole('link')).toHaveCount(0);
  await expect(s.getByText(/delete|remove|download|upload/i)).toHaveCount(0);
});

test('one check-in shows the same day on both sides', async ({ page }) => {
  const c = await setup('PhotosOne');
  await consent(c);
  await photo(c, '2026-12-10', 'front', NOW);
  await signIn(page, c);
  await open(page, c);
  const s = section(page);
  await expect(s.getByLabel('Before')).toHaveValue('2026-12-10');
  await expect(s.getByLabel('Now')).toHaveValue('2026-12-10');
  await expect(s.getByRole('img', { name: 'Front, 10 Dec 2026' })).toHaveCount(2);
});

test('opted in with no photos yet shows an empty state', async ({ page }) => {
  const c = await setup('PhotosEmpty');
  await consent(c);
  await signIn(page, c);
  for (look of ['dark', 'light'] as const) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, c);
    await expect(page.getByTestId('progress-photos-empty')).toContainText('has not added any yet');
    await expect(section(page).locator('img, select')).toHaveCount(0);
    await shot(page, `${look}-390-empty`);
  }
});

test('a client who has not opted in has no Progress photos section', async ({ page }) => {
  const c = await setup('PhotosOff');
  await signIn(page, c);
  for (look of ['dark', 'light'] as const) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, c);
    await expect(page.getByRole('button', { name: '+ Log metric' })).toBeVisible();
    await expect(page.getByTestId('progress-photos')).toHaveCount(0);
    await expect(page.getByText('Progress photos')).toHaveCount(0);
    await shot(page, `${look}-390-not-opted-in`);
  }
});

test('another coach sees nothing: no section, no rows, no links', async ({ page }) => {
  const owner = await setup('PhotosOwner');
  await consent(owner);
  const p = await photo(owner, '2026-12-10', 'front', NOW);
  const other = await setup('PhotosOther');

  // In the browser: the other coach cannot open this client at all.
  await signIn(page, other);
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto(`/clients/${owner.clientId}/metrics`);
  await expect(page.getByTestId('progress-photos')).toHaveCount(0);
  await expect(page.locator('img[src*="progress-photos"]')).toHaveCount(0);
  expect(urls.some((u) => u.includes('progress-photos') && u.includes('token='))).toBe(false);

  // At the database: the owner's coach sees the photo (so an empty answer below means something) and the other does not.
  const mine = await coachApi(owner);
  expect((await mine.from('progress_photos').select('id').eq('client_id', owner.clientId)).data).toHaveLength(1);
  const api = await coachApi(other);
  expect((await api.from('workspace_members').select('user_id').eq('user_id', other.coachId)).data).toHaveLength(1);
  expect((await api.from('progress_photos').select('id').eq('client_id', owner.clientId)).data).toEqual([]);
  expect((await api.from('progress_photo_consents').select('client_id').eq('client_id', owner.clientId)).data).toEqual([]);
  expect((await api.storage.from('progress-photos').createSignedUrl(p.photoPath, 60)).data?.signedUrl).toBeUndefined();
  expect((await api.storage.from('progress-photos').download(p.photoPath)).data).toBeNull();
  await api.from('progress_photos').delete().eq('id', p.id);
  await api.storage.from('progress-photos').remove([p.photoPath]);
  expect((await admin.from('progress_photos').select('id').eq('id', p.id)).data).toHaveLength(1);
  expect((await admin.storage.from('progress-photos').download(p.photoPath)).error).toBeNull();
});

test('the client\'s own coach cannot edit or delete photos through the database either', async () => {
  const c = await setup('PhotosRO');
  await consent(c);
  const p = await photo(c, '2026-12-10', 'front', NOW);
  const api = await coachApi(c);
  const seen = await api.from('progress_photos').select('id').eq('id', p.id);
  expect(seen.data).toHaveLength(1);
  await api.from('progress_photos').delete().eq('id', p.id);
  await api.from('progress_photos').update({ angle: 'back' }).eq('id', p.id);
  await api.storage.from('progress-photos').remove([p.photoPath]);
  const after = await admin.from('progress_photos').select('angle').eq('id', p.id).single();
  expect(after.data?.angle).toBe('front');
  expect((await admin.storage.from('progress-photos').download(p.photoPath)).error).toBeNull();
});
