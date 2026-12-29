import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { TRUSTED_DEVICE_COOKIE, trustedDeviceToken } from '../src/lib/coach-security/tokens';
import { endStandIn, standInTurnstile } from './turnstile';

/** The web app under test (same port as playwright.config.ts: E2E_WEB_PORT, 3000 by default). */
export const WEB_URL = `http://localhost:${process.env.E2E_WEB_PORT ?? '3000'}`;

/** Local Supabase's mail catcher (Mailpit). MAILPIT_URL overrides it, e.g. on the CI port range. */
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

export const COACH_EMAIL = 'coach@demo.local';

/** Where the setup project (auth.setup.ts) saves the demo coach's signed-in cookies. Git-ignored. */
export const COACH_STATE = join(__dirname, '.auth', 'coach.json');

/** The user id for an email (service role), for fixtures. */
export async function userIdByEmail(email: string): Promise<string> {
  const admin = serviceClient();
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit.id;
    if (data.users.length < 1000) break;
  }
  throw new Error(`No account for ${email}`);
}

/**
 * Coach sign-in security (lib/coach-security): a password alone never opens the coach site. Specs that aren't about
 * sign-in security sign in as a coach who has finished the two-step set-up on a trusted device: this marks the set-up
 * finished and puts a correctly signed trusted-device cookie (TRUSTED_DEVICE_SECRET from apps/web/.env.local, read by
 * global-setup) in the browser, exactly as "Trust this device for 30 days" does. coach-signin-security.spec covers the
 * real set-up, code step, recovery codes and the trusted device itself.
 */
export async function trustThisDevice(context: BrowserContext, email: string): Promise<string> {
  const secret = process.env.TRUSTED_DEVICE_SECRET;
  if (!secret) throw new Error('TRUSTED_DEVICE_SECRET is not set: run pnpm --filter web env:local');
  const userId = await userIdByEmail(email);
  const admin = serviceClient();
  const existing = await admin.from('coach_security').select('device_epoch, codes_generated_at').eq('user_id', userId).maybeSingle();
  if (existing.error) throw existing.error;
  if (!existing.data?.codes_generated_at) {
    const up = await admin.from('coach_security').upsert({ user_id: userId, codes_generated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (up.error) throw up.error;
  }
  const token = await trustedDeviceToken(secret, userId, existing.data?.device_epoch ?? 0);
  await context.addCookies([{ name: TRUSTED_DEVICE_COOKIE, value: token, url: WEB_URL, httpOnly: true, sameSite: 'Lax' }]);
  return userId;
}

/**
 * The sign-in page is ready to type in: Continue is enabled, so the page's own code runs and the Cloudflare check
 * (standInTurnstile, called before the page was opened) has answered. An email typed earlier is wiped when the form starts.
 */
export async function signInReady(page: Page) {
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled({ timeout: 30_000 });
}

/** Waits for the Cloudflare check, then presses Continue. */
export async function submitSignIn(page: Page) {
  await signInReady(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

/** Fills and sends the sign-in form on this (trusted) device. Where it lands is up to the caller to check.
 * `from`: the page to open first; a coach page sends a signed-out visitor to /sign-in and back afterwards. */
export async function fillSignIn(page: Page, email: string, password: string, from = '/sign-in') {
  // An email with no account (the "unknown email" check) just signs in without the cookie.
  await trustThisDevice(page.context(), email).catch((e: unknown) => {
    if (!(e instanceof Error && e.message.startsWith('No account'))) throw e;
  });
  await standInTurnstile(page);
  await page.goto(from);
  await signInReady(page);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await submitSignIn(page);
  // The Cloudflare check, the password and the two-step decision take a moment on a busy machine: wait for the form to
  // finish (it leaves /sign-in, or shows an error) before the caller checks where it landed.
  await Promise.race([
    page.waitForURL((url) => url.pathname !== '/sign-in', { timeout: 20_000 }),
    page.locator('[data-error-code]').first().waitFor({ timeout: 20_000 }),
  ]).catch(() => undefined);
  await endStandIn(page);
}

/** Waits until a pop-up has stopped moving: a tap on a button that is still sliding up can land beside it. */
export async function popUpStill(popUp: Locator) {
  await popUp.evaluate((el) => Promise.all((el.closest('dialog') ?? el).getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))));
}

/**
 * On Home, drawn. Home is a shell page: the browser checks the session after the address is already /home, so a test
 * that goes on straight away (clears cookies, opens another page) can race that check's own redirect.
 */
export async function expectHome(page: Page) {
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** Signs in through the real sign-in form (the setup project, and specs that test signing in itself). */
export async function signInThroughForm(page: Page, email = COACH_EMAIL, password = 'demo-password-123') {
  await fillSignIn(page, email, password);
  await expectHome(page);
}

/**
 * Starts this page signed in as the demo coach, on the Clients page. Reuses the session the setup project saved once
 * per run instead of filling the sign-in form in every test (sign-in.spec covers the form itself). Falls back to the
 * form when the saved session is missing, e.g. a run with --no-deps.
 * Never sign this shared session out: signing out ends it for every test in the run. Sign-out tests use their own.
 */
export async function signInAsCoach(page: Page) {
  if (existsSync(COACH_STATE)) {
    const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
    await page.context().clearCookies();
    await page.context().addCookies(state.cookies);
  } else {
    await signInThroughForm(page);
  }
  // Most specs start from the Clients page (home.spec covers the landing page itself).
  await page.goto('/clients');
}

/** Signs out the way a coach does: Profile, Sign out, then Sign out again in the "Sign out?" check. */
export async function signOutFromProfile(page: Page) {
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click();
}

/**
 * Database two-step (supabase/migrations/20261121010000_coach_db_enforcement.sql): a coach's token reaches their
 * workspace only for a session the coach website vouched for after two-step. A spec that signs a coach in with a
 * password outside the browser stands in for the website here (service role). Harmless for clients.
 */
export async function vouchForSession(signedIn: SupabaseClient<Database>): Promise<void> {
  const { data } = await signedIn.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('vouchForSession: not signed in');
  const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub: string; session_id: string };
  const now = Date.now();
  const { error } = await serviceClient().from('coach_secure_sessions').upsert(
    { session_id: claims.session_id, user_id: claims.sub, via: 'totp', auth_at: new Date(now - 60_000).toISOString(), expires_at: new Date(now + 86_400_000).toISOString() },
    { onConflict: 'session_id' },
  );
  if (error) throw error;
}

/** Service-role client: test fixtures and cleanup only, never app code. */
export function serviceClient(): SupabaseClient<Database> {
  let url = process.env.SUPABASE_URL;
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const out = execSync('supabase status -o env', { encoding: 'utf8' });
    const get = (name: string) => out.match(new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm'))?.[1];
    url = get('API_URL');
    key = get('SERVICE_ROLE_KEY');
  }
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or run local Supabase.');
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

/** One set row of the builder by its place, e.g. setRow(page, 'Barbell Squat', 'set 1') (warm-ups and drops count). */
export function setRow(page: Page, exercise: string, row: string): Locator {
  return page.getByRole('group', { name: `${exercise} ${row}`, exact: true });
}

/** Picks a set's type from its letter menu: 'Warm-up', 'Normal', 'Failure' or 'Drop set'. */
export async function pickSetType(row: Locator, type: 'Warm-up' | 'Normal' | 'Failure' | 'Drop set') {
  await row.getByRole('button', { name: /^Set type: / }).click();
  await row.getByRole('menuitemradio', { name: type, exact: true }).click();
  await expect(row.getByRole('button', { name: `Set type: ${type}`, exact: true })).toBeVisible();
}

/**
 * Opens the picker from `button` and picks one exercise by its exact name. "+ Exercise" picks several (tap each, then
 * "Add N exercises"); the swap picker adds the one exercise straight away.
 */
export async function pickExercise(page: Page, buttonName: string, exercise: string) {
  await page.getByRole('button', { name: buttonName, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search exercises').fill(exercise);
  await dialog.getByRole('option', { name: exercise, exact: true }).click();
  if (buttonName === '+ Exercise') await dialog.getByRole('button', { name: 'Add 1 exercise', exact: true }).click();
  else await dialog.getByRole('button', { name: 'Add to workout', exact: true }).click();
  await expect(dialog).toBeHidden();
}

const SECTION_PRESETS = ['Warm-Up', 'Core', 'Main', 'Finisher', 'Cool-down'];

/**
 * Taps a row of the builder's More: the round "..." menu on a computer or iPad, the bottom More sheet on an iPhone.
 * `title` is the row's title: "Pick one", "Section" or "Reorder".
 */
export async function openMoreRow(page: Page, title: 'Pick one' | 'Section' | 'Reorder') {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const phone = (page.viewportSize()?.width ?? 1280) < 600;
  const name = new RegExp(`^${title}`);
  if (phone) await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name }).click();
  else await page.getByRole('group', { name: 'More', exact: true }).getByRole('button', { name }).click();
}

/** Adds a section at the end of the builder: a preset by its name, anything else through "Custom…". */
export async function addSection(page: Page, name: string) {
  await openMoreRow(page, 'Section');
  const menu = page.getByRole('group', { name: 'Add a section', exact: true });
  if (SECTION_PRESETS.includes(name)) {
    await menu.getByRole('button', { name, exact: true }).click();
  } else {
    await menu.getByRole('button', { name: 'Custom…', exact: true }).click();
    await menu.getByLabel('Custom section name').fill(name);
    await menu.getByRole('button', { name: 'Add section', exact: true }).click();
  }
  await expect(menu).toBeHidden();
  await expect(page.getByRole('group', { name: `Section ${name}`, exact: true })).toBeVisible();
}

/** The workout page's ⋯ (beside Assign): opens it and picks Duplicate or Delete…. */
export async function workoutPageMenu(page: Page, name: string, item: 'Duplicate' | 'Delete…'): Promise<void> {
  await page.getByRole('button', { name: `More for ${name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** The workout's notes box: empty notes fold to "+ Add notes", which opens it. */
export async function workoutNotes(page: Page): Promise<Locator> {
  const add = page.getByRole('button', { name: '+ Add notes', exact: true });
  if (await add.isVisible()) await add.click();
  return page.getByLabel('Workout notes (optional)');
}

/** Builds and saves a 1-block workout through the UI: Barbell Squat, 3 sets of 8 at 60 (coach's units, kg by default). */
export async function createWorkout(page: Page, name: string): Promise<void> {
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(name);
  await pickExercise(page, '+ Exercise', 'Barbell Squat');
  // A new exercise starts with one set; "+ Set" copies it.
  const row = setRow(page, 'Barbell Squat', 'set 1');
  await row.getByLabel('Reps', { exact: true }).fill('8');
  await row.getByLabel(/^Weight/).fill('60');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add a set to Barbell Squat' }).click();
  await expect(setRow(page, 'Barbell Squat', 'set 3')).toBeVisible();
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Saved')).toBeVisible();
}

/** One day of the program grid, e.g. programCell(page, 1, 4) is "Week 1, Day 4". */
export function programCell(page: Page, week: number, day: number): Locator {
  return page.getByRole('group', { name: `Week ${week}, Day ${day}`, exact: true });
}

/**
 * Creates a program through the UI, then puts library workouts on it with each cell's "+" button (the keyboard and
 * touch path). Ends on the program page with every change saved.
 */
/**
 * A row of a Library list (Workouts, Programs, Exercises on a phone): the list item whose title is exactly `name`. The
 * whole row is one link, named by everything on it (title and meta line), so look rows up by their title instead.
 */
export function listRow(list: Locator, name: string): Locator {
  return list.getByRole('listitem').filter({ has: list.page().getByText(name, { exact: true }) });
}

/**
 * A client page (Overview, Training) listens for changes and, the first time it joins, reads its data once more
 * (LiveRefresh); that reload re-renders the page and closes a ⋯ menu or a pop-up opened meanwhile, and can move the
 * scroll. Waits until the page is listening and that first reload is on screen, so what a test opens next stays open.
 */
export async function clientPageSettled(page: Page): Promise<void> {
  await expect(page.locator('[data-live="live"]')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('[data-reloads]:not([data-reloads="0"])')).toBeAttached({ timeout: 15_000 });
}

/**
 * Opens a ⋯ menu. A click may scroll its button into view first (and again, if a sticky bar covers it), and the browser
 * delivers that scroll event a frame later, after the click has opened the menu: a scroll closes the menu (it is fixed,
 * so it would drift). Put the button mid-screen and let that scroll event land before clicking, so the click doesn't scroll.
 */
export async function openOptions(button: Locator): Promise<void> {
  await button.evaluate(
    (el) =>
      new Promise<void>((done) => {
        el.scrollIntoView({ block: 'center' });
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
  await button.click();
}

/** The program page's settings (Auto progression, Live Sync, name, weeks) fold away below the plan: open them. */
export async function openProgramSettings(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: /Program settings/ });
  // Right after a load or reload the server-rendered toggle can be clicked before React has hydrated it, and that
  // click is lost: click again until it opens (re-reading the state first, so a late first click isn't undone).
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

export async function createProgram(
  page: Page,
  name: string,
  weeks: number,
  slots: { week: number; day: number; workoutName: string }[],
): Promise<void> {
  await page.goto('/programs/new');
  await page.getByLabel('Program name').fill(name);
  await page.getByLabel('Weeks', { exact: true }).fill(String(weeks));
  await page.getByRole('button', { name: 'Create program' }).click();
  await expect(page).toHaveURL(/\/programs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  for (const slot of slots) {
    await page.getByRole('button', { name: `Add a workout to week ${slot.week}, day ${slot.day}`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: `Add a workout to Week ${slot.week}, Day ${slot.day}` });
    await dialog.getByLabel('Search workouts').fill(slot.workoutName);
    await dialog.getByRole('button', { name: slot.workoutName, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(programCell(page, slot.week, slot.day).getByRole('button', { name: slot.workoutName, exact: true })).toBeVisible();
  }
  if (slots.length > 0) await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
}

/**
 * Waits until the page's own requests have been quiet for `quietMs`: no router fetch still in flight after an action
 * (closing a pop-up, a server action's revalidate). Opening a pop-up while one is pending makes Next.js reload the
 * whole page (an app race, reported in PR #197), which would take the pop-up away mid-test. Call it right after the
 * action, so the fetch it starts is counted. (page.waitForLoadState('networkidle') can't do this: on a page that has
 * already loaded it returns at once.)
 */
export async function settle(page: Page, quietMs = 500) {
  let inFlight = 0;
  let lastChange = Date.now();
  const started = () => {
    inFlight += 1;
    lastChange = Date.now();
  };
  const ended = () => {
    inFlight = Math.max(0, inFlight - 1);
    lastChange = Date.now();
  };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  try {
    await expect.poll(() => inFlight === 0 && Date.now() - lastChange >= quietMs, { timeout: 15_000, intervals: [100] }).toBe(true);
  } finally {
    page.off('request', started);
    page.off('requestfinished', ended);
    page.off('requestfailed', ended);
  }
}

export type SeedLogOptions = {
  workspaceId: string;
  clientId: string;
  name: string;
  /** The planned (client calendar) workout this log follows; omit for an unplanned log. */
  plannedWorkoutId?: string | null;
  status?: 'in_progress' | 'completed' | 'discarded';
  /** ISO timestamps. A completed log needs finishedAt. */
  startedAt: string;
  finishedAt?: string | null;
  autoFinished?: boolean;
  /** Completed sets of Barbell Squat at `weightKg` x `reps` (default 3 at 60 x 8 = 1,440 kg). */
  sets?: number;
  weightKg?: number;
  reps?: number;
  /** The last `notDone` sets are unticked (no actuals, not completed). */
  notDone?: number;
  /** Name of the exercise the squat replaced ("Swapped from ..."). */
  swappedFrom?: string;
  /** Name of a second exercise the client added on top of the plan (it has no planned counterpart). */
  addedExercise?: string;
  /** Sections the blocks can point at. */
  sections?: { id: string; name: string }[];
  /** Who logged it (workout_logs.logged_by): the client on the phone, or a coach in a session. Default none. */
  loggedBy?: string;
  /**
   * Replaces the default single squat block. Each exercise gets `sets` sets (default 2); the exercises being done
   * (all of a straight block, only the picked one of a pick-one group) have them ticked. `picked` is the name of
   * the picked option, or null/omitted for a pick-one group nobody has chosen from.
   */
  blocks?: SeedLogBlock[];
};

export type SeedLogBlock = { sectionId?: string; choice?: boolean; picked?: string | null; exercises: string[]; sets?: number };

/**
 * Inserts a finished (or in-progress, or discarded) workout log with one Barbell Squat exercise, straight into the
 * tables with the service role (the phone's save_workout_log needs the client's own session). Returns the log id;
 * delete it with `admin.from('workout_logs').delete().eq('id', id)` (the tree goes with it).
 */
export async function seedLog(admin: SupabaseClient<Database>, o: SeedLogOptions): Promise<string> {
  const status = o.status ?? 'completed';
  const sets = o.sets ?? 3;
  const finishedAt = o.finishedAt ?? (status === 'in_progress' ? null : o.startedAt);
  const exercise = await admin.from('exercises').select('id').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single();
  if (exercise.error) throw exercise.error;

  const named = async (name: string) => {
    const r = await admin.from('exercises').select('id').eq('name', name).or(`workspace_id.is.null,workspace_id.eq.${o.workspaceId}`).limit(1).single();
    if (r.error) throw r.error;
    return r.data.id;
  };
  const swappedFromId = o.swappedFrom ? await named(o.swappedFrom) : null;
  const addedId = o.addedExercise ? await named(o.addedExercise) : null;

  const log = await admin
    .from('workout_logs')
    .insert({
      workspace_id: o.workspaceId,
      client_id: o.clientId,
      workout_id: o.plannedWorkoutId ?? null,
      name: o.name,
      status,
      started_at: o.startedAt,
      finished_at: finishedAt,
      last_activity_at: finishedAt ?? o.startedAt,
      auto_finished: o.autoFinished ?? false,
      logged_by: o.loggedBy ?? null,
    })
    .select('id')
    .single();
  if (log.error) throw log.error;
  const logId = log.data.id;

  if (o.blocks) {
    const names = new Map(o.sections?.map((x) => [x.id, x.name]));
    for (const [position, b] of o.blocks.entries()) {
      const blockId = crypto.randomUUID();
      const exIds = b.exercises.map(() => crypto.randomUUID());
      const pickedId = b.choice && b.picked ? exIds[b.exercises.indexOf(b.picked)] : undefined;
      const bi = await admin.from('log_blocks').insert({
        id: blockId, log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position,
        kind: b.choice ? 'choice' : 'straight',
        section_id: b.sectionId ?? null, section_name: b.sectionId ? (names.get(b.sectionId) ?? null) : null,
        picked_exercise_id: pickedId ?? null,
      });
      if (bi.error) throw bi.error;
      for (const [k, name] of b.exercises.entries()) {
        const exercise_id = await named(name);
        const le = await admin.from('log_exercises').insert({
          id: exIds[k]!, block_id: blockId, log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: k, exercise_id,
          planned_workout_exercise_id: o.plannedWorkoutId ? crypto.randomUUID() : null,
        });
        if (le.error) throw le.error;
        const live = !b.choice || exIds[k] === pickedId;
        const rows = Array.from({ length: b.sets ?? 2 }, (_, p) => ({
          log_exercise_id: exIds[k]!, log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: p,
          target_reps_min: 8, target_reps_max: 8, target_weight_kg: 20,
          actual_reps: live ? 8 : null, actual_weight_kg: live ? 20 : null, completed_at: live ? (finishedAt ?? o.startedAt) : null,
        }));
        const ss = await admin.from('log_sets').insert(rows);
        if (ss.error) throw ss.error;
      }
    }
    return logId;
  }

  const block = await admin.from('log_blocks').insert({ log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: 0 }).select('id').single();
  if (block.error) throw block.error;
  const ex = await admin
    .from('log_exercises')
    .insert({ block_id: block.data.id, log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: 0, exercise_id: exercise.data.id, swapped_from_exercise_id: swappedFromId, planned_workout_exercise_id: o.plannedWorkoutId ? crypto.randomUUID() : null })
    .select('id')
    .single();
  if (ex.error) throw ex.error;
  if (sets > 0) {
    const rows = Array.from({ length: sets }, (_, position) => {
      const done = position < sets - (o.notDone ?? 0);
      return {
      log_exercise_id: ex.data.id,
      log_id: logId,
      workspace_id: o.workspaceId,
      client_id: o.clientId,
      position,
      target_reps_min: 8,
      target_reps_max: 8,
      target_weight_kg: o.weightKg ?? 60,
      actual_reps: done ? (o.reps ?? 8) : null,
      actual_weight_kg: done ? (o.weightKg ?? 60) : null,
      completed_at: done ? (finishedAt ?? o.startedAt) : null,
      };
    });
    const inserted = await admin.from('log_sets').insert(rows);
    if (inserted.error) throw inserted.error;
  }
  if (addedId) {
    const b2 = await admin.from('log_blocks').insert({ log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: 1 }).select('id').single();
    if (b2.error) throw b2.error;
    const e2 = await admin
      .from('log_exercises')
      .insert({ block_id: b2.data.id, log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: 0, exercise_id: addedId })
      .select('id')
      .single();
    if (e2.error) throw e2.error;
    const s2 = await admin.from('log_sets').insert({
      log_exercise_id: e2.data.id, log_id: logId, workspace_id: o.workspaceId, client_id: o.clientId, position: 0,
      actual_reps: 10, actual_weight_kg: 20, completed_at: finishedAt ?? o.startedAt,
    });
    if (s2.error) throw s2.error;
  }
  return logId;
}

/**
 * Inserts a client's scheduled workout with sections: one block per entry, each exercise with 2 sets of 8 at 20 kg.
 * Delete it with `admin.from('workouts').delete().eq('id', id)`.
 */
export async function seedSectionedWorkout(
  admin: SupabaseClient<Database>,
  o: { workspaceId: string; clientId: string; name: string; scheduledOn: string; sections: { id: string; name: string }[]; blocks: SeedLogBlock[] },
): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: o.workspaceId, client_id: o.clientId, scheduled_on: o.scheduledOn, name: o.name }).select('id').single();
  if (w.error) throw w.error;
  const names = new Map(o.sections.map((x) => [x.id, x.name]));
  for (const [position, b] of o.blocks.entries()) {
    const blk = await admin.from('workout_blocks').insert({
      workout_id: w.data.id, workspace_id: o.workspaceId, client_id: o.clientId, position, kind: b.choice ? 'choice' : 'straight',
      section_id: b.sectionId ?? null, section_name: b.sectionId ? (names.get(b.sectionId) ?? null) : null,
    }).select('id').single();
    if (blk.error) throw blk.error;
    for (const [k, name] of b.exercises.entries()) {
      const ex = await admin.from('exercises').select('id').eq('name', name).or(`workspace_id.is.null,workspace_id.eq.${o.workspaceId}`).limit(1).single();
      if (ex.error) throw ex.error;
      const we = await admin.from('workout_exercises').insert({
        block_id: blk.data.id, workout_id: w.data.id, workspace_id: o.workspaceId, client_id: o.clientId, position: k, exercise_id: ex.data.id,
      }).select('id').single();
      if (we.error) throw we.error;
      const sets = await admin.from('workout_sets').insert(
        [0, 1].map((p) => ({
          workout_exercise_id: we.data.id, workout_id: w.data.id, workspace_id: o.workspaceId, client_id: o.clientId, position: p,
          target_reps_min: 8, target_reps_max: 8, target_weight_kg: 20,
        })),
      );
      if (sets.error) throw sets.error;
    }
  }
  return w.data.id;
}

/** The Clients list opens on Active; pending invites wait under their own "Invited" chip. */
export async function showInvites(page: Page): Promise<void> {
  const chip = page.getByRole('group', { name: 'Filter clients' }).getByRole('button', { name: /^Invited/ });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
}

/**
 * The date field of a pop-up window's day picker (Assign, Move to…, Add a workout, Assign a program). Quick days come
 * first and the field opens with "Pick a date…", so this opens it when it is still closed.
 */
export async function dateField(dialog: Locator, label: 'Date' | 'Start date' = 'Date'): Promise<Locator> {
  const field = dialog.getByLabel(label, { exact: true });
  const open = dialog.getByRole('button', { name: 'Pick a date…' });
  await expect(field.or(open).first()).toBeVisible();
  if (await open.isVisible()) await open.click();
  await expect(field).toBeVisible();
  return field;
}

/** The Move button of "Move to…": "Move to Sat 14 Nov" once a day is picked, plain "Move" while the date is invalid. */
export const moveButton = (dialog: Locator) => dialog.getByRole('button', { name: /^Move( to .+)?$/ });

/** The newest "Your CalTracker code" email to this address (Mailpit), as its code. */
export async function emailCodeFor(email: string, after = 0): Promise<string> {
  const api = `${MAILPIT_URL}/api/v1`;
  let code: string | undefined;
  await expect
    .poll(
      async () => {
        const res = await fetch(`${api}/search?query=${encodeURIComponent(`to:"${email}" subject:"Your Sovafit code"`)}`);
        const body = (await res.json()) as { messages: { ID: string; Created: string; To: { Address: string }[] }[] };
        const msg = body.messages.find((m) => m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase()) && Date.parse(m.Created) >= after);
        if (!msg) return undefined;
        const full = (await (await fetch(`${api}/message/${msg.ID}`)).json()) as { Text: string; HTML: string };
        code = /\b(\d{6,10})\b/.exec(full.Text || full.HTML.replace(/<[^>]+>/g, ' '))?.[1];
        return code;
      },
      { timeout: 20_000 },
    )
    .toBeTruthy();
  return code!;
}

/** The first set-up starts with a code to the account's email: send it and enter it. */
export async function proveEmail(page: Page, email: string) {
  await expect(page.getByRole('heading', { name: 'Check it’s you' })).toBeVisible();
  const since = Date.now() - 2000;
  await page.getByRole('button', { name: 'Email me a code' }).click();
  // The code form posts (never a GET that puts the code in the address) and is ready.
  await expect(page.locator('form[method="post"][data-hydrated]').filter({ has: page.getByLabel('Code from the email') })).toBeVisible();
  await page.getByLabel('Code from the email').fill(await emailCodeFor(email, since));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Secure your account' })).toBeVisible();
}


/**
 * Board WB2: Save (or Assign) asks once about exercises with no values. In a test whose workout leaves an exercise
 * blank on purpose, answer "Client picks" (the workout saves as the test built it, the blank sets under a filled one
 * filled). Does nothing when the question doesn't come within a moment.
 */
export async function answerBlankExercises(page: Page): Promise<boolean> {
  // A pop-up on a page of its own; inside a sheet, a panel in the builder.
  const ask = page.getByRole('alertdialog').filter({ hasText: /has no |have no numbers/ }).or(page.getByTestId('blank-exercises-panel'));
  const shown = await ask.first().waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false);
  if (shown) {
    await ask.first().getByRole('button', { name: 'Client picks (shows their last time)' }).click();
    await ask.first().waitFor({ state: 'hidden' });
  }
  return shown;
}

/** Clicks Save (by its accessible name) and answers the blank-exercise question if it comes (answerBlankExercises). */
export async function saveAnswering(page: Page, name = 'Save workout'): Promise<void> {
  await page.getByRole('button', { name }).click();
  await answerBlankExercises(page);
}

/**
 * A workout for the coach's session logger (approved mockups of 2026-11-25), scheduled on `scheduledOn`: Barbell Squat
 * (3 × 5 @ 100 kg), a superset Barbell Deadlift + Dumbbell Romanian Deadlift, Cable Crossover with a Pushups substitute,
 * Dumbbell Bicep Curl. Only exercises the CI library has (the fixture plus CalTracker's extras). Returns the workout id; deleting the workout (or the client) removes it.
 */
export async function seedLoggerWorkout(
  admin: SupabaseClient<Database>,
  o: { workspaceId: string; clientId: string; scheduledOn: string; name?: string },
): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: o.workspaceId, client_id: o.clientId, scheduled_on: o.scheduledOn, name: o.name ?? 'Lower Body A' }).select('id').single();
  if (w.error) throw w.error;
  const owner = { workout_id: w.data.id, workspace_id: o.workspaceId, client_id: o.clientId };
  const exerciseId = async (name: string) => {
    const ex = await admin.from('exercises').select('id').eq('name', name).is('workspace_id', null).limit(1).single();
    if (ex.error) throw ex.error;
    return ex.data.id;
  };
  const blocks: Array<{ kind: 'straight' | 'superset'; exercises: Array<{ name: string; kg: number; reps: number }> }> = [
    { kind: 'straight', exercises: [{ name: 'Barbell Squat', kg: 100, reps: 5 }] },
    { kind: 'superset', exercises: [{ name: 'Barbell Deadlift', kg: 70, reps: 8 }, { name: 'Dumbbell Romanian Deadlift', kg: 24, reps: 8 }] },
    { kind: 'straight', exercises: [{ name: 'Cable Crossover', kg: 26, reps: 10 }] },
    { kind: 'straight', exercises: [{ name: 'Dumbbell Bicep Curl', kg: 12, reps: 12 }] },
  ];
  for (const [position, b] of blocks.entries()) {
    const blk = await admin.from('workout_blocks').insert({ ...owner, position, kind: b.kind }).select('id').single();
    if (blk.error) throw blk.error;
    for (const [k, e] of b.exercises.entries()) {
      const we = await admin.from('workout_exercises').insert({ ...owner, block_id: blk.data.id, position: k, exercise_id: await exerciseId(e.name) }).select('id').single();
      if (we.error) throw we.error;
      const sets = await admin.from('workout_sets').insert(
        [0, 1, 2].map((p) => ({ ...owner, workout_exercise_id: we.data.id, position: p, target_reps_min: e.reps, target_reps_max: e.reps, target_weight_kg: e.kg })),
      );
      if (sets.error) throw sets.error;
      if (e.name === 'Cable Crossover') {
        const set = () => ({ id: crypto.randomUUID(), setType: 'normal', targetRepsMin: 15, targetRepsMax: 15, targetWeightKg: null, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null });
        const sub = await admin.from('workout_substitutes').insert({
          ...owner, workout_exercise_id: we.data.id, position: 0, exercise_id: await exerciseId('Pushups'), note: 'If the benches are all taken', sets: [set(), set(), set()] as never,
        } as never);
        if (sub.error) throw sub.error;
      }
    }
  }
  return w.data.id;
}

/** A day of the client's Training calendar: the tile or cell that picks it. */
export const dayTile = (page: Page, date: string): Locator => page.locator(`[data-date="${date}"]`);

/**
 * Picks a day on the client's Training calendar (it must be on screen) and returns the Selected day card, which holds
 * that day's workouts. Does nothing when the day is already the selected one. Retried, as a tap before the page is
 * ready does nothing.
 */
export async function openDay(page: Page, date: string): Promise<Locator> {
  const card = page.locator(`[data-selected-day="${date}"]`);
  // A dialog that has just closed takes its history step back first: that would undo the day picked meanwhile.
  await expect(page).not.toHaveURL(/[?&]sheet=/);
  // The calendar itself can take longer than the usual 5 s to load on a busy machine.
  await expect(dayTile(page, date)).toBeVisible({ timeout: 20_000 });
  await expect(async () => {
    if (!(await card.isVisible())) await dayTile(page, date).click();
    await expect(card).toBeVisible({ timeout: 1000 });
  }).toPass();
  return card;
}
