import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { seedLog, serviceClient, setRow } from '../helpers';

// Visual (screenshot) regression tests: docs/runbooks/visual-tests.md. Everything on screen comes from made-up data
// seeded here into a workspace of its own ("Harbor Strength"), so the pictures never depend on what other specs or a
// developer left in the local database.

/**
 * The browser's clock, frozen (page.clock.setFixedTime): "today" in the browser is Wednesday 19 November 2025, 10:00
 * UTC. The server keeps the real time (its sign-in security compares times with the database's), so every date the
 * screens show comes from data seeded at fixed dates in November 2025 and pages opened at fixed dates (?from=). A year
 * back on purpose: the server's own time windows (Home's last 14 / next 7 days, the Clients list's 28, strength's 91)
 * never reach the seeded rows, whatever the real date, so those parts always show the same (quiet) state.
 */
export const FIXED_NOW = new Date('2025-11-19T10:00:00Z');
export const FIXED_TODAY = '2025-11-19';

export const VIEWPORTS = {
  iphone: { width: 390, height: 844 },
  'ipad-portrait': { width: 768, height: 1024 },
  'ipad-landscape': { width: 1024, height: 768 },
  desktop: { width: 1440, height: 900 },
} as const;
export type ViewportName = keyof typeof VIEWPORTS;
export const ALL_VIEWPORTS = Object.keys(VIEWPORTS) as ViewportName[];

export const VISUAL_COACH = { email: 'visual-coach@visual.test', password: 'visual-password-123', firstName: 'Maya', lastName: 'Ortiz' };
export const VISUAL_WORKSPACE = 'Harbor Strength';
/** The live logger's own studio (see seedVisualWorkspace). */
export const LOGGER_COACH = { email: 'visual-logger-coach@visual.test', firstName: 'Sam', lastName: 'Reyes' };
export const LOGGER_WORKSPACE = 'Harbor Strength Studio';
const LOGGER_CLIENTS: [ViewportName, string, string][] = [
  ['iphone', 'Lena', 'Brandt'],
  ['ipad-portrait', 'Omar', 'Haddad'],
  ['ipad-landscape', 'Priya', 'Nair'],
  ['desktop', 'Tom', 'Weber'],
];

/** Where the visual setup saves the coaches' signed-in cookies. Git-ignored (e2e/.auth). */
export const VISUAL_STATE = join(__dirname, '..', '.auth', 'visual-coach.json');
export const LOGGER_STATE = join(__dirname, '..', '.auth', 'visual-logger-coach.json');
/** Ids of the seeded rows, written by the setup for the specs. */
export const VISUAL_IDS = join(__dirname, '..', '.auth', 'visual-ids.json');

export type VisualIds = {
  coachId: string;
  workspaceId: string;
  clients: Record<'ana' | 'ben' | 'chloe' | 'dev', string>;
  libraryWorkoutId: string;
  programId: string;
  /** Ana's workout on FIXED_TODAY, not started: the logger's start screen. */
  loggerWorkoutId: string;
  loggerWorkspaceId: string;
  /** Per viewport: a client of the logger studio with a workout on FIXED_TODAY, started by the logger test. */
  loggers: Record<ViewportName, { clientId: string; workoutId: string }>;
};

export function visualIds(): VisualIds {
  return JSON.parse(readFileSync(VISUAL_IDS, 'utf8')) as VisualIds;
}

const CLIENTS = [
  { key: 'ana', first: 'Ana', last: 'Silva' },
  { key: 'ben', first: 'Ben', last: 'Okafor' },
  { key: 'chloe', first: 'Chloe', last: 'Park' },
  { key: 'dev', first: 'Dev', last: 'Rao' },
] as const;

async function deleteUserByEmail(admin: SupabaseClient<Database>, email: string) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) {
      const del = await admin.auth.admin.deleteUser(hit.id);
      if (del.error) throw del.error;
      return;
    }
    if (data.users.length < 1000) return;
  }
}

async function createUser(admin: SupabaseClient<Database>, email: string, password: string, first: string, last: string): Promise<string> {
  const u = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { first_name: first, last_name: last } });
  if (u.error) throw u.error;
  return u.data.user.id;
}

const must = <T>(r: { data: T; error: unknown }): NonNullable<T> => {
  if (r.error) throw r.error instanceof Error ? r.error : new Error(JSON.stringify(r.error));
  return r.data as NonNullable<T>;
};

async function exerciseId(admin: SupabaseClient<Database>, name: string): Promise<string> {
  return must(await admin.from('exercises').select('id').eq('name', name).is('workspace_id', null).limit(1).single()).id;
}

type SeedExercise = { name: string; sets: { reps: number; kg: number | null }[] };

/** A workout (library when clientId is null, else on the client's calendar) with one straight block per exercise. */
async function seedWorkout(
  admin: SupabaseClient<Database>,
  o: { workspaceId: string; clientId: string | null; name: string; scheduledOn?: string; notes?: string; exercises: SeedExercise[] },
): Promise<string> {
  const w = must(
    await admin
      .from('workouts')
      .insert({ workspace_id: o.workspaceId, client_id: o.clientId, scheduled_on: o.scheduledOn ?? null, name: o.name, notes: o.notes ?? null })
      .select('id')
      .single(),
  );
  for (const [position, ex] of o.exercises.entries()) {
    const block = must(
      await admin.from('workout_blocks').insert({ workout_id: w.id, workspace_id: o.workspaceId, client_id: o.clientId, position }).select('id').single(),
    );
    const we = must(
      await admin
        .from('workout_exercises')
        .insert({ block_id: block.id, workout_id: w.id, workspace_id: o.workspaceId, client_id: o.clientId, position: 0, exercise_id: await exerciseId(admin, ex.name) })
        .select('id')
        .single(),
    );
    must(
      await admin.from('workout_sets').insert(
        ex.sets.map((s, p) => ({
          workout_exercise_id: we.id, workout_id: w.id, workspace_id: o.workspaceId, client_id: o.clientId, position: p,
          target_reps_min: s.reps, target_reps_max: s.reps, target_weight_kg: s.kg,
        })),
      ),
    );
  }
  return w.id;
}

const LOWER: SeedExercise[] = [
  { name: 'Barbell Squat', sets: [{ reps: 8, kg: 60 }, { reps: 8, kg: 60 }, { reps: 6, kg: 70 }] },
  { name: 'Barbell Deadlift', sets: [{ reps: 5, kg: 90 }, { reps: 5, kg: 90 }] },
  { name: 'Plank', sets: [{ reps: 1, kg: null }, { reps: 1, kg: null }] },
];
const UPPER: SeedExercise[] = [
  { name: 'Pushups', sets: [{ reps: 12, kg: null }, { reps: 12, kg: null }, { reps: 10, kg: null }] },
  { name: 'Dumbbell Bicep Curl', sets: [{ reps: 10, kg: 12 }, { reps: 10, kg: 12 }] },
  { name: 'Cable Crossover', sets: [{ reps: 12, kg: 15 }, { reps: 12, kg: 15 }] },
];

/**
 * Deletes and re-creates the visual coach, their workspace and everything in it. Runs once per visual run (the
 * visual-setup project), so every run starts from the same rows.
 */
export async function seedVisualWorkspace(): Promise<VisualIds> {
  const admin = serviceClient();
  // Workspace first (its rows go with it), then the people.
  const old = await admin.from('workspaces').select('id').in('name', [VISUAL_WORKSPACE, LOGGER_WORKSPACE]);
  for (const w of must(old)) must(await admin.from('workspaces').delete().eq('id', w.id));
  await deleteUserByEmail(admin, VISUAL_COACH.email);
  await deleteUserByEmail(admin, LOGGER_COACH.email);
  for (const c of CLIENTS) await deleteUserByEmail(admin, `visual-${c.key}@visual.test`);
  for (const [viewport] of LOGGER_CLIENTS) await deleteUserByEmail(admin, `visual-logger-${viewport}@visual.test`);

  const coachId = await createUser(admin, VISUAL_COACH.email, VISUAL_COACH.password, VISUAL_COACH.firstName, VISUAL_COACH.lastName);
  const workspaceId = must(await admin.from('workspaces').insert({ name: VISUAL_WORKSPACE }).select('id').single()).id;
  must(await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: coachId, role: 'owner' }));
  // Comped: no trial banner counting down days on every coach page.
  must(await admin.from('workspace_billing').upsert({ workspace_id: workspaceId, status: 'comped', comp_reason: 'test' }, { onConflict: 'workspace_id' }));
  must(await admin.from('profiles').update({ units: 'kg', bio: 'Strength coach in Lisbon. Made-up account for screenshot tests.' }).eq('id', coachId));

  const clients = {} as VisualIds['clients'];
  for (const [i, c] of CLIENTS.entries()) {
    const id = await createUser(admin, `visual-${c.key}@visual.test`, 'visual-client-123', c.first, c.last);
    clients[c.key] = id;
    must(await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: id, role: 'client', created_at: `2025-10-0${i + 1}T09:00:00Z` }));
  }

  // Library: two workouts and a 4-week program using them.
  const libraryWorkoutId = await seedWorkout(admin, { workspaceId, clientId: null, name: 'Lower Body Strength', notes: 'Brace hard on every rep.', exercises: LOWER });
  const upperId = await seedWorkout(admin, { workspaceId, clientId: null, name: 'Upper Push', exercises: UPPER });
  const programId = must(await admin.from('programs').insert({ workspace_id: workspaceId, name: '4-Week Foundations', weeks: 4 }).select('id').single()).id;
  const slots = [1, 2, 3, 4].flatMap((week) => [
    { week, day: 1, workout_id: libraryWorkoutId },
    { week, day: 3, workout_id: upperId },
    { week, day: 5, workout_id: libraryWorkoutId },
  ]);
  must(await admin.from('program_workouts').insert(slots.map((s, position) => ({ ...s, program_id: programId, workspace_id: workspaceId, position }))));

  // Ana's November: done workouts in the first half, today's (open in the logger) and some ahead.
  const ana = clients.ana;
  const done: [string, SeedExercise[], string][] = [
    ['2025-11-03', LOWER, 'Lower Body Strength'],
    ['2025-11-05', UPPER, 'Upper Push'],
    ['2025-11-10', LOWER, 'Lower Body Strength'],
    ['2025-11-12', UPPER, 'Upper Push'],
    ['2025-11-17', LOWER, 'Lower Body Strength'],
  ];
  for (const [day, exercises, name] of done) {
    const wid = await seedWorkout(admin, { workspaceId, clientId: ana, name, scheduledOn: day, exercises });
    await seedLog(admin, { workspaceId, clientId: ana, name, plannedWorkoutId: wid, startedAt: `${day}T08:00:00Z`, finishedAt: `${day}T08:52:00Z`, sets: 3, weightKg: 60, reps: 8 });
  }
  const loggerWorkoutId = await seedWorkout(admin, { workspaceId, clientId: ana, name: 'Lower Body Strength', scheduledOn: FIXED_TODAY, exercises: LOWER });
  const ahead: [string, SeedExercise[], string][] = [
    ['2025-11-21', UPPER, 'Upper Push'],
    ['2025-11-24', LOWER, 'Lower Body Strength'],
    ['2025-11-26', UPPER, 'Upper Push'],
    ['2025-11-28', LOWER, 'Lower Body Strength'],
  ];
  for (const [day, exercises, name] of ahead) await seedWorkout(admin, { workspaceId, clientId: ana, name, scheduledOn: day, exercises });
  // A few on Ben too, so the Clients list has more than one shape of row.
  await seedWorkout(admin, { workspaceId, clientId: clients.ben, name: 'Upper Push', scheduledOn: '2025-11-20', exercises: UPPER });
  const benLog = await seedWorkout(admin, { workspaceId, clientId: clients.ben, name: 'Lower Body Strength', scheduledOn: '2025-11-14', exercises: LOWER });
  await seedLog(admin, { workspaceId, clientId: clients.ben, name: 'Lower Body Strength', plannedWorkoutId: benLog, startedAt: '2025-11-14T17:30:00Z', finishedAt: '2025-11-14T18:20:00Z' });

  // Program progression. Ana's Overview card reads the browser's frozen clock (week 2 of 12 on 19 Nov 2025). The full
  // page reads the server's real clock, so its run (in the logger studio, below, so the real-dated logs never show on
  // the main workspace's Home) is dated from the real today (week 2 of 12; the iPad portrait one is a 6-week program, to show a short timeline); the page shows week numbers only, never
  // dates, so it looks the same every day.
  must(await admin.from('program_assignments').insert({ workspace_id: workspaceId, client_id: ana, program_name: 'Lower Strength', weeks: 12, start_date: '2025-11-10' }));
  // Messages: a short thread with Ana and one with Ben, at fixed times.
  const thread = async (clientId: string, lines: [from: 'coach' | 'client', at: string, body: string][]) => {
    const conv = must(await admin.from('conversations').insert({ workspace_id: workspaceId, client_id: clientId }).select('id').single()).id;
    for (const [from, at, body] of lines) {
      must(await admin.from('messages').insert({ conversation_id: conv, workspace_id: workspaceId, sender_id: from === 'coach' ? coachId : clientId, body, created_at: at }));
    }
    must(await admin.from('conversations').update({ last_message_at: lines.at(-1)![1] }).eq('id', conv));
  };
  await thread(ana, [
    ['client', '2025-11-17T09:05:00Z', 'Squats felt strong today. Hit all three sets!'],
    ['coach', '2025-11-17T09:20:00Z', 'Great work Ana. We go up 2.5 kg on Wednesday.'],
    ['client', '2025-11-18T18:40:00Z', 'Sounds good. See you at 8.'],
  ]);
  await thread(clients.ben, [['client', '2025-11-14T19:00:00Z', 'Can we move Thursday to the evening?']]);

  // The live logger starts a session, which every other screen would show ("training now"). So it runs in a studio of
  // its own, one client per viewport (one session at a time per client), each with last week's session to compare.
  const loggerCoachId = await createUser(admin, LOGGER_COACH.email, VISUAL_COACH.password, LOGGER_COACH.firstName, LOGGER_COACH.lastName);
  const loggerWorkspaceId = must(await admin.from('workspaces').insert({ name: LOGGER_WORKSPACE }).select('id').single()).id;
  must(await admin.from('workspace_members').insert({ workspace_id: loggerWorkspaceId, user_id: loggerCoachId, role: 'owner' }));
  must(await admin.from('workspace_billing').upsert({ workspace_id: loggerWorkspaceId, status: 'comped', comp_reason: 'test' }, { onConflict: 'workspace_id' }));
  must(await admin.from('profiles').update({ units: 'kg' }).eq('id', loggerCoachId));
  const loggers = {} as VisualIds['loggers'];
  for (const [viewport, first, last] of LOGGER_CLIENTS) {
    const id = await createUser(admin, `visual-logger-${viewport}@visual.test`, 'visual-client-123', first, last);
    must(await admin.from('workspace_members').insert({ workspace_id: loggerWorkspaceId, user_id: id, role: 'client', created_at: '2025-10-01T09:00:00Z' }));
    const before = await seedWorkout(admin, { workspaceId: loggerWorkspaceId, clientId: id, name: 'Lower Body Strength', scheduledOn: '2025-11-12', exercises: LOWER });
    await seedLog(admin, { workspaceId: loggerWorkspaceId, clientId: id, name: 'Lower Body Strength', plannedWorkoutId: before, startedAt: '2025-11-12T08:00:00Z', finishedAt: '2025-11-12T08:50:00Z', sets: 3, weightKg: 57.5, reps: 8 });
    const workoutId = await seedWorkout(admin, { workspaceId: loggerWorkspaceId, clientId: id, name: 'Lower Body Strength', scheduledOn: FIXED_TODAY, exercises: LOWER });
    loggers[viewport] = { clientId: id, workoutId };
    const realToday = new Date().toISOString().slice(0, 10);
    const runStart = new Date(Date.parse(`${realToday}T00:00:00Z`) - 8 * 86_400_000).toISOString().slice(0, 10);
    must(await admin.from('program_assignments').insert({ workspace_id: loggerWorkspaceId, client_id: id, program_name: 'Lower Strength', weeks: viewport === 'ipad-portrait' ? 6 : 12, start_date: runStart }));
    for (const [offset, kg, reps] of [[1, 60, 8], [3, 60, 8], [7, 65, 10]] as const) {
      const day = new Date(Date.parse(`${runStart}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
      await seedLog(admin, { workspaceId: loggerWorkspaceId, clientId: id, name: 'Lower Body Strength', startedAt: `${day}T08:00:00Z`, finishedAt: `${day}T08:52:00Z`, sets: 3, weightKg: kg, reps });
    }
  }

  // The Messages screen marks its thread read, which would change the unread badge on every other screen. So it shows
  // a studio thread the coach has already read: opening it changes nothing.
  const lena = loggers.iphone.clientId;
  const conv = must(await admin.from('conversations').insert({ workspace_id: loggerWorkspaceId, client_id: lena }).select('id').single()).id;
  const lines: [string, string, string][] = [
    [lena, '2025-11-17T09:05:00Z', 'Squats felt strong today. Hit all three sets!'],
    [loggerCoachId, '2025-11-17T09:20:00Z', 'Great work Lena. We go up 2.5 kg on Wednesday.'],
    [lena, '2025-11-18T18:40:00Z', 'Sounds good. See you at 8.'],
  ];
  for (const [sender, at, body] of lines) must(await admin.from('messages').insert({ conversation_id: conv, workspace_id: loggerWorkspaceId, sender_id: sender, body, created_at: at }));
  must(await admin.from('conversations').update({ last_message_at: '2025-11-18T18:40:00Z' }).eq('id', conv));
  must(await admin.from('conversation_reads').upsert({ conversation_id: conv, user_id: loggerCoachId, last_read_at: '2025-11-18T19:00:00Z' }, { onConflict: 'conversation_id,user_id' }));

  // No badges ever appear on these logs: the award job (pg_cron) needs Vault secrets that local stacks and CI don't have.

  return { coachId, workspaceId, clients, libraryWorkoutId, programId, loggerWorkoutId, loggerWorkspaceId, loggers };
}

/** Puts the visual coach's saved session (and trusted-device cookie) into this browser. */
export async function useVisualCoach(context: BrowserContext, which: 'main' | 'logger' = 'main') {
  const file = which === 'main' ? VISUAL_STATE : LOGGER_STATE;
  if (!existsSync(file)) throw new Error('No visual coach session: run the visual-setup project first.');
  const state = JSON.parse(readFileSync(file, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  await context.clearCookies();
  await context.addCookies(state.cookies);
}

/**
 * Every visual test: browser clock frozen at FIXED_NOW, UTC, reduced motion. `test.use({ frozenClock: false })` for
 * screens with the Cloudflare check (sign-in): Turnstile never passes with the browser a year behind. Those screens
 * show no dates.
 */
export const test = base.extend<{ frozenClock: boolean; freeze: void }>({
  frozenClock: [true, { option: true }],
  freeze: [
    async ({ page, frozenClock }, use) => {
      if (frozenClock) await page.clock.setFixedTime(FIXED_NOW);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await use();
    },
    { auto: true },
  ],
});
export { expect };

/** Things that change by themselves and are masked in every picture (the Turnstile check, avatars, timestamps). */
function dynamicMasks(page: Page): Locator[] {
  return [
    // Cloudflare Turnstile draws its own frame.
    page.locator('iframe[src*="challenges.cloudflare.com"], .cf-turnstile, [data-turnstile]'),
    page.locator('time'),
    // "© 2026 Sovafit": the server's year.
    page.getByText(/©\s*\d{4}/),
    page.locator('[data-visual-mask]'),
  ];
}

/** Waits until fonts and every image on the page are loaded and the page has stopped changing. */
export async function settle(page: Page) {
  await page.waitForLoadState('load');
  // Late data (charts, counts) arrives over fetch; open realtime sockets don't count against network idle.
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await page.evaluate(async () => {
    await document.fonts.ready;
    const imgs = Array.from(document.images);
    for (const img of imgs) {
      img.loading = 'eager';
      // Async decoding can leave a tall full-page capture with photos not yet painted.
      img.decoding = 'sync';
    }
    await Promise.all(
      imgs
        .filter((img) => !img.complete)
        .map((img) => new Promise<void>((resolve) => { img.addEventListener('load', () => resolve(), { once: true }); img.addEventListener('error', () => resolve(), { once: true }); })),
    );
    // Two frames: layout after the last image.
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  });
}

/** Screenshot of the whole page (fullPage unless asked otherwise), named `<name>-<viewport>.png`. */
export async function snap(page: Page, name: string, viewport: ViewportName, o: { mask?: Locator[]; fullPage?: boolean } = {}) {
  await settle(page);
  await expect(page).toHaveScreenshot(`${name}-${viewport}.png`, {
    fullPage: o.fullPage ?? true,
    mask: [...dynamicMasks(page), ...(o.mask ?? [])],
  });
}

export { setRow };
