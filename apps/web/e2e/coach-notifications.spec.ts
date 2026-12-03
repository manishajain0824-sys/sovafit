import { expect, test, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { COACH_PASSWORD, deleteCoach, newCoachWithClient, signInAs, unique } from './assign-helpers';
import { WEB_URL, serviceClient, vouchForSession } from './helpers';

// The coach's bell (spec 2026-12-02-client-metrics): a value a client types in the app shows as a count on the bell and
// "New value" on their Clients row; opening the line goes to their Metrics and clears both. Apple Health imports and
// the coach's own values add nothing. Each test makes its own coach (in lb) with clients Maya and Leo. Values are saved
// as the signed-in client (anon key + their token), as the app does, so the database trigger sees who typed them.
const admin = serviceClient();
const CLIENT_PASSWORD = 'client-password-123';
const today = () => new Intl.DateTimeFormat('en-CA').format(new Date());

/** A Supabase client signed in as a real user with the anon key, as the phone and the website are. */
async function signedInAs(email: string, password: string): Promise<SupabaseClient<Database>> {
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!anonKey) throw new Error('SUPABASE_ANON_KEY is not set (see e2e/global-setup.ts).');
  const client = createClient<Database>(process.env.SUPABASE_URL!, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return client;
}

type Phone = { id: string; phone: SupabaseClient<Database> };
type Setup = Awaited<ReturnType<typeof newCoachWithClient>> & { maya: Phone; leo: Phone };

async function client(workspaceId: string, first: string, last: string): Promise<Phone> {
  const email = `bell-${first.toLowerCase()}-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: CLIENT_PASSWORD, email_confirm: true, user_metadata: { first_name: first, last_name: last } });
  if (u.error) throw u.error;
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: u.data.user.id, phone: await signedInAs(email, CLIENT_PASSWORD) };
}

async function setup(): Promise<Setup> {
  const c = await newCoachWithClient(admin, 'Bell');
  const u = await admin.from('profiles').update({ units: 'lb' }).eq('id', c.coachId);
  if (u.error) throw u.error;
  return { ...c, maya: await client(c.workspaceId, 'Maya', 'Reyes'), leo: await client(c.workspaceId, 'Leo', 'Park') };
}

async function teardown(s: Setup) {
  await deleteCoach(admin, s);
  await admin.auth.admin.deleteUser(s.maya.id);
  await admin.auth.admin.deleteUser(s.leo.id);
}

/** The client types a value in the app (a manual value, entered by them). */
async function logAsClient(s: Setup, who: Phone, metricKey: 'weight_kg' | 'body_fat_pct', value: number) {
  const r = await who.phone.from('body_metrics').insert({
    workspace_id: s.workspaceId,
    client_id: who.id,
    metric_key: metricKey,
    value,
    measured_on: today(),
    source: 'manual',
    entered_by_role: 'client',
  });
  if (r.error) throw r.error;
}

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications(, \d+ unread)?$/ });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Notifications' });
const clientRow = (page: Page, id: string) => page.locator(`[data-client-id="${id}"]`);

test('a client value shows a count on the bell and "New value" on Clients; tapping the line opens Metrics and clears both', async ({ page }) => {
  const s = await setup();
  try {
    await signInAs(page, s.email);
    await expect(bell(page)).toHaveAccessibleName('Notifications');

    // Live: the count arrives on the open page (Realtime), no reload.
    await logAsClient(s, s.maya, 'weight_kg', 82.736);
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 unread');

    await page.goto('/clients');
    await expect(clientRow(page, s.maya.id).getByText('New value', { exact: true })).toBeVisible();
    await expect(clientRow(page, s.leo.id).getByText('New value', { exact: true })).toHaveCount(0);

    await bell(page).click();
    const line = panel(page).getByRole('link', { name: /Maya logged Weight 182\.4 lb/ });
    await expect(line).toBeVisible();
    await expect(line).toContainText('New');
    await line.click();
    await expect(page).toHaveURL(new RegExp(`/clients/${s.maya.id}/metrics$`));
    await expect(panel(page)).toBeHidden();
    await expect(bell(page)).toHaveAccessibleName('Notifications');

    await page.goto('/clients');
    await expect(clientRow(page, s.maya.id)).toBeVisible();
    await expect(clientRow(page, s.maya.id).getByText('New value', { exact: true })).toHaveCount(0);
    // The line stays in the list, read.
    await bell(page).click();
    await expect(panel(page).getByRole('link', { name: /Maya logged Weight 182\.4 lb/ })).not.toContainText('New');
  } finally {
    await teardown(s);
  }
});

test('Mark all read empties the count', async ({ page }) => {
  const s = await setup();
  try {
    await logAsClient(s, s.maya, 'weight_kg', 70);
    await logAsClient(s, s.leo, 'body_fat_pct', 18.5);
    await signInAs(page, s.email);
    await page.goto('/clients');
    await expect(bell(page)).toHaveAccessibleName('Notifications, 2 unread');
    await bell(page).click();
    await expect(panel(page).getByRole('link')).toHaveCount(2);
    await expect(panel(page).getByRole('link', { name: /Leo logged Body fat 18\.5%/ })).toBeVisible();
    await panel(page).getByRole('button', { name: 'Mark all read' }).click();
    await expect(bell(page)).toHaveAccessibleName('Notifications');
    await expect(panel(page).getByRole('button', { name: 'Mark all read' })).toHaveCount(0);
    await expect(panel(page).getByText('New', { exact: true })).toHaveCount(0);
    const left = await admin.from('coach_notifications').select('id').eq('recipient_id', s.coachId).is('read_at', null);
    expect(left.data).toEqual([]);

    await page.reload();
    await expect(clientRow(page, s.maya.id)).toBeVisible();
    await expect(page.getByText('New value', { exact: true })).toHaveCount(0);
  } finally {
    await teardown(s);
  }
});

test("an Apple Health import or the coach's own value adds nothing", async ({ page }) => {
  const s = await setup();
  try {
    const health = await s.maya.phone.from('body_metrics').insert({
      workspace_id: s.workspaceId,
      client_id: s.maya.id,
      metric_key: 'weight_kg',
      value: 71,
      measured_on: today(),
      source: 'apple_health',
      entered_by_role: 'client',
      external_id: `hk-${unique()}`,
    });
    if (health.error) throw health.error;
    const coach = await signedInAs(s.email, COACH_PASSWORD);
    await vouchForSession(coach);
    const own = await coach.from('body_metrics').insert({
      workspace_id: s.workspaceId,
      client_id: s.leo.id,
      metric_key: 'weight_kg',
      value: 90,
      measured_on: today(),
      source: 'manual',
      entered_by_role: 'coach',
    });
    if (own.error) throw own.error;

    const lines = await admin.from('coach_notifications').select('id').eq('workspace_id', s.workspaceId);
    expect(lines.data).toEqual([]);
    await signInAs(page, s.email);
    await page.goto('/clients');
    await expect(clientRow(page, s.maya.id)).toBeVisible();
    await expect(bell(page)).toHaveAccessibleName('Notifications');
    await expect(page.getByText('New value', { exact: true })).toHaveCount(0);
    await bell(page).click();
    await expect(panel(page).getByText("Nothing new. You'll see it here when a client logs a value.")).toBeVisible();
  } finally {
    await teardown(s);
  }
});

const SIZES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: 'iPad rail', viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true },
  { name: 'desktop', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false },
] as const;

test('the bell is reachable at phone, iPad rail and desktop sizes', async ({ browser }) => {
  const s = await setup();
  try {
    await logAsClient(s, s.maya, 'weight_kg', 70);
    for (const size of SIZES) {
      const context = await browser.newContext({ baseURL: WEB_URL, viewport: size.viewport, isMobile: size.isMobile, hasTouch: size.hasTouch });
      const page = await context.newPage();
      try {
        await signInAs(page, s.email);
        for (const path of ['/home', '/clients', '/messages', '/workouts']) {
          // Phone: one bell per main page header; iPad and desktop: the one in the menu.
          if (path !== '/home') await page.goto(path);
          await expect(bell(page), `${size.name} ${path}`).toHaveCount(1);
          await expect(bell(page), `${size.name} ${path}`).toHaveAccessibleName('Notifications, 1 unread');
        }
        await page.goto('/clients');
        const box = await bell(page).boundingBox();
        expect(box, size.name).not.toBeNull();
        expect(box!.width, size.name).toBeGreaterThanOrEqual(44);
        await bell(page).click();
        await expect(panel(page)).toBeVisible();
        await expect(panel(page).getByRole('link', { name: /Maya logged Weight/ })).toBeVisible();
        const p = await panel(page).boundingBox();
        expect(p!.x + p!.width, size.name).toBeLessThanOrEqual(size.viewport.width);
        // Escape closes it and puts focus back on the bell.
        await page.keyboard.press('Escape');
        await expect(panel(page)).toBeHidden();
        await expect(bell(page)).toBeFocused();
        // Back closes it too, not the page.
        await bell(page).click();
        await expect(panel(page)).toBeVisible();
        await page.goBack();
        await expect(panel(page)).toBeHidden();
        await expect(page).toHaveURL(/\/clients$/);
      } finally {
        await context.close();
      }
    }
  } finally {
    await teardown(s);
  }
});
