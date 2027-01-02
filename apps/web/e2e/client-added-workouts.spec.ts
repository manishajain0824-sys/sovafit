import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';
import { addDays, browserToday, demoWorkspace, freshClient, nextMonday, unique } from './assign-helpers';
import { dateField, openDay, seedLog, serviceClient, signInAsCoach } from './helpers';
import { SIZES, auditInPage } from './ui-audit-rules';

// Workouts a client added to a coming rest day, on the coach's client calendar (drawn 24 Dec 2026): Open to read, Move
// and Remove, nothing else, and never part of the week's plan. Each test makes its own client, who adds the workout
// the way the phone does. Whole-screen pictures go to ADDED_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.ADDED_SHOTS_DIR;
const created = { users: [] as string[], exercises: [] as string[] };
let workspaceId: string;
let core: { id: string; name: string; sec?: number; reps?: number; each?: boolean }[];

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
  core = [];
  for (const x of [{ name: 'Plank', sec: 45 }, { name: 'Dead Bug', reps: 10 }, { name: 'Side Plank', sec: 30, each: true }, { name: 'Pallof Press', reps: 12, each: true }, { name: 'Bird Dog', reps: 10, each: true }, { name: 'Hollow Hold', sec: 30 }]) {
    const r = await admin.from('exercises').insert({ workspace_id: workspaceId, name: x.name, source: 'custom', tracking_type: x.sec ? 'time' : 'reps', per_side: x.each ? 'side' : null }).select('id').single();
    if (r.error) throw r.error;
    created.exercises.push(r.data.id);
    core.push({ id: r.data.id, ...x });
  }
});

test.afterAll(async () => {
  for (const id of created.users) {
    await admin.from('workout_logs').delete().eq('client_id', id);
    await admin.from('workouts').delete().eq('client_id', id);
    await admin.auth.admin.deleteUser(id);
  }
  if (created.exercises.length) await admin.from('exercises').delete().in('id', created.exercises);
});

/** A planned workout with the drawing's six exercises. */
async function plan(client: string, name: string, day: string): Promise<string> {
  const w = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: client, name, scheduled_on: day }).select('id').single();
  if (w.error) throw w.error;
  const owner = { workout_id: w.data.id, workspace_id: workspaceId, client_id: client };
  for (const [position, x] of core.entries()) {
    const b = await admin.from('workout_blocks').insert({ ...owner, position }).select('id').single();
    if (b.error) throw b.error;
    const e = await admin.from('workout_exercises').insert({ ...owner, block_id: b.data.id, position: 0, exercise_id: x.id }).select('id').single();
    if (e.error) throw e.error;
    const s = await admin.from('workout_sets').insert([0, 1, 2].map((p) => ({ ...owner, workout_exercise_id: e.data.id, position: p, target_duration_s: x.sec ?? null, target_reps_min: x.reps ?? null, target_reps_max: x.reps ?? null })));
    if (s.error) throw s.error;
  }
  return w.data.id;
}

type Phone = SupabaseClient<Database>;
/** A client who may add workouts, signed in as on their phone. */
async function newClient(first = 'Priya'): Promise<{ id: string; phone: Phone }> {
  const id = await freshClient(admin, workspaceId, first, `Added${unique()}`);
  created.users.push(id);
  const on = await admin.from('client_settings').upsert({ workspace_id: workspaceId, user_id: id, allow_workout_swap: true });
  if (on.error) throw on.error;
  const user = await admin.auth.admin.getUserById(id);
  const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const s = await phone.auth.signInWithPassword({ email: user.data.user!.email!, password: 'client-password-123' });
  if (s.error) throw s.error;
  // The phone records its zone. Here that is the coach's, so the two agree on what today is whenever the test runs. (The
  // database passes over a plain 'UTC'.)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const z = await phone.from('profiles').update({ time_zone: zone === 'UTC' ? 'Etc/UTC' : zone }).eq('id', id).select('id').single();
  if (z.error) throw z.error;
  return { id, phone };
}

async function add(phone: Phone, day: string, kind: 'past' | 'coach' | 'blank', sourceId: string | null, name: string): Promise<string> {
  const id = randomUUID();
  const r = await phone.rpc('add_workout_to_rest_day', { p_id: id, p_day: day, p_source_kind: kind, p_source_id: sourceId, p_name: name } as never);
  if (r.error) throw new Error(`${r.error.message} (${r.error.hint})`);
  return id;
}

/** The added workout's row, as the client reads it (service role has no access to this table). */
async function rowOf(phone: Phone, id: string) {
  const r = await phone.from('client_added_workouts').select('day, log_id').eq('id', id).maybeSingle();
  if (r.error) throw r.error;
  return r.data;
}
/** Everything planned for the client: must stay exactly as it was, whatever is done to an added one. */
async function planned(client: string) {
  const r = await admin.from('workouts').select('id, name, scheduled_on, updated_at').eq('client_id', client).order('id');
  if (r.error) throw r.error;
  return r.data;
}

const goTo = async (page: Page, client: string, day: string) => {
  await page.goto(`/clients/${client}/training?from=${day}&day=${day}`);
  return openDay(page, day);
};
const cardOf = (day: Locator, name: string) => day.locator('[data-calendar-card]').filter({ hasText: name });
const menuItems = (page: Page) => page.getByRole('menuitem').allTextContents();

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(400);
    // A dialog covers the window: the whole page would show it off centre.
    const dialog = (await page.getByRole('dialog').or(page.getByRole('alertdialog')).count()) > 0;
    await page.screenshot({ path: join(SHOTS, `${name}-${theme}.png`), fullPage: !dialog });
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test('Open to read, Move and Remove; the week and the plan stay as they were', async ({ page }) => {
      test.slow();
      const c = await newClient();
      await signInAsCoach(page);
      const today = await browserToday(page);
      const [day, free] = [addDays(today, 2), addDays(today, 3)];
      const source = await plan(c.id, 'Core', addDays(today, -1));
      await plan(c.id, 'Lower Body', addDays(today, 1));
      await goTo(page, c.id, day);
      const week = page.getByTestId('week-summary');
      const before = await week.innerText();
      const plan0 = await planned(c.id);

      const id = await add(c.phone, day, 'coach', source, 'Core');
      let selected = await goTo(page, c.id, day);
      const card = cardOf(selected, 'Core');
      await expect(card).toContainText('6 exercises · Plank, Dead Bug, Side Plank');
      await expect(card.getByText('Added by client', { exact: true })).toBeVisible();
      expect(await week.innerText()).toBe(before);
      // Nothing of a planned workout's: no Edit, Log session, chip or link.
      await expect(card.getByRole('link')).toHaveCount(0);
      expect(await card.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent))).toEqual(['Core', 'Open: Core', 'Options for Core']);
      const audit = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow: [{ i: 0, rule: 'logo' }], scope: `[data-selected-day="${day}"]` });
      expect(audit.found).toEqual([]);
      await shot(page, `${size}-card`);

      // Open: read-only, and never the builder.
      const url = page.url();
      const open = card.getByRole('button', { name: 'Open: Core' });
      await open.click();
      const dialog = page.getByRole('dialog', { name: 'Core' });
      await expect(dialog.getByText(/^\w{3} \d+ \w{3} · Added by client · View only$/)).toBeVisible();
      expect((await dialog.getByRole('listitem').allInnerTexts()).map((t) => t.replace(/\s*\n+\s*/g, ' | '))).toEqual([
        'Plank | 3 × 45 sec', 'Dead Bug | 3 × 10', 'Side Plank | 3 × 30 sec each side', 'Pallof Press | 3 × 12 each side', 'Bird Dog | 3 × 10 each side', 'Hollow Hold | 3 × 30 sec',
      ]);
      await expect(dialog.getByRole('button')).toHaveCount(1); // only the ×
      // A sheet at the bottom of a phone, a pop-up in the middle elsewhere (once it has slid in).
      const view = page.viewportSize()!;
      const offBy = async () => {
        const box = (await dialog.boundingBox())!;
        return Math.abs(size === 'phone' ? box.y + box.height - view.height : box.y + box.height / 2 - view.height / 2);
      };
      await expect.poll(offBy).toBeLessThan(3);
      await shot(page, `${size}-open`);
      await dialog.getByRole('button').click();
      await expect(dialog).toBeHidden();
      await expect(open).toBeFocused();
      expect(page.url()).toBe(url);

      // The menu: Move and Remove only.
      const dots = card.getByRole('button', { name: 'Options for Core' });
      await dots.click();
      expect(await menuItems(page)).toEqual(['Move', 'Remove']);
      await shot(page, `${size}-menu`);
      await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
      const move = page.getByRole('dialog');
      await (await dateField(move)).fill(free);
      await move.getByRole('button', { name: /^Move/ }).last().click();
      await expect(move).toBeHidden();
      await expect.poll(async () => (await rowOf(c.phone, id))?.day).toBe(free);

      selected = await goTo(page, c.id, free);
      await cardOf(selected, 'Core').getByRole('button', { name: 'Options for Core' }).click();
      await page.getByRole('menuitem', { name: 'Remove' }).click();
      const ask = page.getByRole('alertdialog');
      await expect(ask).toContainText(/Remove Core from \w+day\?/);
      await expect(ask).toContainText(/\w+day becomes a rest day again\./);
      await shot(page, `${size}-remove`);
      await ask.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(cardOf(selected, 'Core')).toHaveCount(0);
      await expect.poll(async () => rowOf(c.phone, id), { timeout: 20_000 }).toBeNull();
      expect(await planned(c.id)).toEqual(plan0);
    });

    test('Build my own, and one whose original was deleted, have no Open', async ({ page }) => {
      const c = await newClient();
      await signInAsCoach(page);
      const today = await browserToday(page);
      const [own, gone] = [addDays(today, 2), addDays(today, 3)];
      const source = await plan(c.id, 'Core', addDays(today, -1));
      await add(c.phone, own, 'blank', null, 'My workout');
      await add(c.phone, gone, 'coach', source, 'Core');
      const del = await admin.from('workouts').delete().eq('id', source);
      expect(del.error).toBeNull();

      const mine = cardOf(await goTo(page, c.id, own), 'My workout');
      await expect(mine).toContainText('Exercises come when the client starts it.');
      await expect(mine.getByRole('button', { name: /^Open/ })).toHaveCount(0);
      await shot(page, `${size}-own`);
      await mine.getByRole('button', { name: 'Options for My workout' }).click();
      expect(await menuItems(page)).toEqual(['Move', 'Remove']);

      const lost = cardOf(await goTo(page, c.id, gone), 'Core');
      await expect(lost).toContainText('The original workout was deleted.');
      await expect(lost.getByRole('button', { name: /^Open/ })).toHaveCount(0);
      await shot(page, `${size}-deleted`);
      await lost.getByRole('button', { name: 'Options for Core' }).click();
      expect(await menuItems(page)).toEqual(['Remove']);
    });
  });
}

test('one picked from a past session opens too, and dragging it moves the added row only', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const c = await newClient();
  await signInAsCoach(page);
  const today = await browserToday(page);
  // Monday and Tuesday of next week: the calendar opened on the added day's week must also show where it is dragged to.
  const to = nextMonday(today);
  const day = addDays(to, 1);
  const log = await seedLog(admin, { workspaceId, clientId: c.id, name: 'Monday Upper', startedAt: `${addDays(today, -3)}T10:00:00Z`, loggedBy: c.id });
  const id = await add(c.phone, day, 'past', log, 'Monday Upper');
  const plan0 = await planned(c.id);

  const selected = await goTo(page, c.id, day);
  await cardOf(selected, 'Monday Upper').getByRole('button', { name: 'Open: Monday Upper' }).click();
  await expect(page.getByRole('dialog').getByRole('listitem').first()).toContainText('Barbell Squat');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  const a = (await selected.getByRole('button', { name: 'Monday Upper', exact: true }).boundingBox())!;
  const b = (await page.locator(`[data-date="${to}"]`).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await rowOf(c.phone, id))?.day).toBe(to);
  expect(await planned(c.id)).toEqual(plan0);
});

test('one the client starts shows only its log; a stale page says why Move was refused', async ({ page }) => {
  const c = await newClient();
  await signInAsCoach(page);
  const today = await browserToday(page);
  const day = addDays(today, 2);
  const id = await add(c.phone, day, 'blank', null, 'My workout');
  const selected = await goTo(page, c.id, day);
  const card = cardOf(selected, 'My workout');
  await expect(card).toBeVisible();

  // The coach has Move open when the client starts and finishes it, as the phone does.
  await card.getByRole('button', { name: 'Options for My workout' }).click();
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Move My workout' });
  await (await dateField(dialog)).fill(addDays(today, 3));
  const now = new Date().toISOString();
  const doc = { id: randomUUID(), workoutId: null, name: 'My workout', status: 'completed', startedAt: now, finishedAt: now, lastActivityAt: now, autoFinished: false, revision: 1, notes: null, sections: [], addedWorkoutId: id,
    blocks: [{ id: randomUUID(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [{
      id: randomUUID(), exerciseId: core[1]!.id, exerciseName: 'Dead Bug', trackingType: 'reps', plannedWorkoutExerciseId: null, swappedFromExerciseId: null, note: null,
      sets: [{ id: randomUUID(), setType: 'normal', target: { repsMin: 10, repsMax: 10, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: 60 }, actualReps: 10, actualWeightKg: null, actualDurationS: null, actualDistanceM: null, completedAt: now }],
    }] }],
  };
  const saved = await c.phone.rpc('save_workout_log', { p_doc: doc as never } as never);
  expect(saved.error).toBeNull();
  await expect.poll(async () => (await rowOf(c.phone, id))?.log_id).toBe(doc.id);
  await dialog.getByRole('button', { name: /^Move to / }).click();
  await expect(page.getByText(/already started/i).first()).toBeVisible();
  await expect(card).toHaveCount(0);

  await goTo(page, c.id, day);
  await expect(cardOf(page.locator(`[data-selected-day="${day}"]`), 'My workout')).toHaveCount(0);
  const done = cardOf(await goTo(page, c.id, today), 'My workout');
  await expect(done).toHaveCount(1);
  await expect(done.getByRole('button', { name: 'Options for My workout' })).toHaveCount(0);
  await expect(done).toContainText('Added by client');
});
