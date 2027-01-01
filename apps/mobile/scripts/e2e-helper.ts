// Service-role fixtures for the Maestro flows. LOCAL USE ONLY: never imported by app code.
//   pnpm --filter mobile e2e:invite <email> <name>   create a Demo Coaching invite
//   pnpm --filter mobile e2e:confirm <email>         mark the user's email as confirmed
//   pnpm --filter mobile e2e:cleanup <email>         delete the user and their invites
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts remove <email>   the coach removes this client (Past clients)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts confirmlink <email>   confirmation link from Mailpit
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts invitelink <email> <name>   invite + its caltracker://invite link
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign <email>   the coach assigns "E2E Upper" to this client today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-workouts -   delete every "E2E " workout, program, assignment
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today <email>   "E2E Log" (squat 3 × 8 @ 60 kg) today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today-mixed <email>   "E2E Mixed" (warm-up, superset, drops) today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today-trio <email>   "E2E Trio" (a superset of three exercises) today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today-sections <email> "E2E Sections" (sections, uneven superset, pick-one) today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today-partner <email>  "E2E Partner" (superset: one warm-up, uneven) today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-logs client@demo.local   delete the demo client's logs
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today-progression client@demo.local   "E2E Progress" (squat 3 × 8–10, no weight) today, after a finished 3 × 10 @ 60 kg yesterday
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-profile "<business>" "<bio>"   set the demo coach's business name and bio
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-profile-reset -   put them back (Demo Coaching, no bio)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-message client@demo.local "text"   the coach sends a chat message
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assert-reply client@demo.local "text"   fails unless the client sent it
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assert-read client@demo.local   fails unless the client has read the chat
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-messages client@demo.local   delete the demo client's chat
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-group client@demo.local "text"   group "E2E Squad" with a coach message
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-groups -   delete that group
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-scans client@demo.local   two coach scans (weight 82 kg, 80 kg) and a goal
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-scans client@demo.local   delete the demo client's scans, Metrics entries and goal
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-food-targets client@demo.local   targets 2,000 kcal and 150 g protein
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-food client@demo.local   delete the demo client's meals and targets
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-coach-meals client@demo.local   the seed coach shares "Protein oats" (450 kcal, 35/52/11 g)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-coach-meals client@demo.local   remove the Demo Coaching shared meals
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-filter-meals client@demo.local   "Protein oats" plus a shared meal with no numbers
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-coach-recipe client@demo.local   the seed coach shares "E2E Rice bowl" (4 servings, vegetarian, 10 min prep)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-coach-recipe -   remove that recipe, its shares and its food (run cleanup-food first; the recipe stays when the service role cannot delete it)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-meal-plan client@demo.local   the seed coach assigns "E2E Meal plan" (2 weeks from today: Lunch "E2E Chicken bowl" today, "E2E Tuna wrap" other days, Dinner picks from the recipe book) and shares "E2E Rice bowl"
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-shopping-plan client@demo.local   seed-meal-plan, then the client picks "E2E Rice bowl" for Dinner on Mon and Tue of the shopping week
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-shopping-recipe client@demo.local   (after seed-shopping-plan) the client puts "E2E Rice bowl" on the shopping week's Plan list for 6 servings; seed-shopping-plan takes added recipes off again
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-shopping-recipes client@demo.local   take every added recipe off the client's shopping lists
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts cleanup-meal-plan client@demo.local   end that plan's assignments (the plan and E2E recipe stay; seeding again reuses them; run cleanup-food first)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts community-coach-post "<text>"   the demo coach posts in the community
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts community-buddy-post "<text>"   a second demo client (buddy) posts
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts community-cleanup -   delete "E2E " posts, reports, blocks and the buddy
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-take-over client@demo.local   the seed coach takes over their workout
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-log-set client@demo.local   the coach ticks set 2 (10 reps @ 60 kg)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-hand-back client@demo.local   the coach hands it back
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-idle client@demo.local   the coach's last activity 21 min ago
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-finish client@demo.local   the coach ticks the rest and finishes
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts assign-today-lower client@demo.local   "E2E Lower" (Leg Press per side) today
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-tasks client@demo.local   the coach's tasks (TK3/TK4); cleanup-tasks removes them
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-start client@demo.local   the coach starts today's workout (no phone copy)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts coach-tick client@demo.local <block>   the coach ticks block's next set
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts seed-form vera.e2e@x.com   coach "Luca Bravo" (own workspace) sends
//                    client "Vera Kim" the ready-made "Initial client interview" with a note (QN6/QN7); cleanup-form
//                    deletes both accounts and the workspace; form-status prints the form's status and progress
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts consent-switch on|off   app_config.join_consent_enabled (put it back to off)
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts consent-client <email> "<name>"   a new Demo Coaching client who never agreed
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts agreements <email> <n>   "<n> <source> <now|late>" of the agreements saved
//   pnpm --filter mobile exec tsx scripts/e2e-helper.ts sim-look light|dark [content size]   the booted simulator's look and text size
//   seed-rest-day client@demo.local   rest day + a finished "E2E Past Squat"; log-sets <email> <n> counts done sets
// `serve <port>` exposes the same actions over http://127.0.0.1 for Maestro (see run-e2e.sh). With E2E_PROXY_PORT set
// it also relays that port to local Supabase, switched by net-down / net-up (scripts/mobile-e2e.sh).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { connect, createServer as createNetServer, type Server, type Socket } from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { localMailboxUrl, localPublicKey, pushTarget, readLocalStatus, statusValue } from './local-status';
import {
  LOG_TREE_SELECT,
  WORKOUT_TREE_SELECT,
  addDays,
  completeSet,
  finishLog,
  localToday,
  logRowToDoc,
  shoppingWeek,
  startOfWeek,
  splitFullName,
  startLogFromWorkout,
  updateActual,
  workoutRowToDoc,
  type Database,
  type LogTreeRow,
  type WorkoutDoc,
  type WorkoutLogDoc,
  type WorkoutTreeRow,
} from '@caltracker/shared';

let statusEnv: string | undefined;
/** A value from `supabase status -o env` (read once; kept even when status exits non-zero, see local-status.ts). */
function localStatus(name: string): string | undefined {
  statusEnv ??= readLocalStatus();
  return statusValue(statusEnv, name);
}

function localUrl(): string {
  // Expo's process.env typing is loose (any); cast to the real shape.
  const url = (process.env.SUPABASE_URL as string | undefined) ?? localStatus('API_URL');
  if (!url) throw new Error('Run local Supabase (pnpm db:start) or set SUPABASE_URL.');
  const host = new URL(url).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing to run e2e helpers against non-local Supabase host: ${host}`);
  }
  return url;
}

function serviceClient() {
  const url = localUrl();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY as string | undefined) ?? localStatus('SERVICE_ROLE_KEY');
  if (!key) throw new Error('Run local Supabase (pnpm db:start) or set SUPABASE_SERVICE_ROLE_KEY.');
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

/** A client signed in as the seed coach with the anon key, so RPCs that check auth.uid() see the coach. */
async function coachClient() {
  const key = (process.env.SUPABASE_ANON_KEY as string | undefined) ?? localPublicKey(localStatus);
  if (!key) throw new Error('Run local Supabase (pnpm db:start) or set SUPABASE_ANON_KEY (status printed neither ANON_KEY nor PUBLISHABLE_KEY).');
  const coach = createClient<Database>(localUrl(), key, { auth: { persistSession: false } });
  const { error } = await coach.auth.signInWithPassword({ email: 'coach@demo.local', password: 'demo-password-123' });
  if (error) throw new Error(`Seed coach sign-in failed (run pnpm db:reset): ${error.message}`);
  await vouchForSession(coach);
  return coach;
}

/**
 * Database two-step (20261121010000_coach_db_enforcement.sql): a coach's token reaches the workspace only for a
 * session the coach website vouched for after two-step. This helper signs the coach in with a password, so it stands
 * in for the website (service role), as apps/web/e2e/helpers.ts does.
 */
async function vouchForSession(signedIn: ReturnType<typeof createClient<Database>>): Promise<void> {
  const { data } = await signedIn.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('vouchForSession: not signed in');
  const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub: string; session_id: string };
  const now = Date.now();
  const { error } = await serviceClient()
    .from('coach_secure_sessions')
    .upsert(
      { session_id: claims.session_id, user_id: claims.sub, via: 'totp', auth_at: new Date(now - 60_000).toISOString(), expires_at: new Date(now + 86_400_000).toISOString() },
      { onConflict: 'session_id' },
    );
  if (error) throw error;
}

// Refuses production before any client is made (scripts/assert-not-production.sh).
execFileSync('bash', [join(__dirname, '..', '..', '..', 'scripts', 'assert-not-production.sh')], { stdio: 'inherit' });
const admin = serviceClient();

async function findUserId(email: string): Promise<string | undefined> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
}

/** Creates a Demo Coaching invite and returns the app link for it (what "Open in CalTracker" opens). */
export async function inviteLink(email: string, name: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await invite(email, name, createHash('sha256').update(token).digest('hex'));
  return `caltracker://invite/${token}`;
}

export async function invite(email: string, name: string, tokenHash?: string): Promise<void> {
  const { data: ws, error } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (error) throw error;
  const coachId = await findUserId('coach@demo.local');
  if (!coachId) throw new Error('Seed coach coach@demo.local not found (run pnpm db:reset).');
  await admin.from('client_invites').delete().eq('workspace_id', ws.id).eq('email', email);
  const { error: insErr } = await admin.from('client_invites').insert({
    workspace_id: ws.id,
    email,
    first_name: splitFullName(name).firstName,
    last_name: splitFullName(name).lastName,
    created_by: coachId,
    token_hash: tokenHash ?? createHash('sha256').update(randomBytes(32)).digest('hex'),
  });
  if (insErr) throw insErr;
}

export async function confirm(email: string): Promise<void> {
  const id = await findUserId(email);
  if (!id) throw new Error(`No user with email ${email}`);
  const { error } = await admin.auth.admin.updateUserById(id, { email_confirm: true });
  if (error) throw error;
}

/** The password the Maestro flows type for accounts this helper creates. */
const E2E_PASSWORD = 'e2e-password-123';

/**
 * A confirmed client account with no coach, as if made before sign-up was switched off (the app has no sign-up
 * screen now: new clients join from an invite link).
 */
export async function createUser(email: string, name: string): Promise<void> {
  const { firstName, lastName } = splitFullName(name);
  const { error } = await admin.auth.admin.createUser({
    email,
    password: E2E_PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName },
  });
  if (error) throw error;
}

/** What the dashboard's Remove does (remove_client needs a signed-in coach, so the helper writes the same rows). */
export async function remove(email: string): Promise<void> {
  const id = await findUserId(email);
  if (!id) throw new Error(`No user with email ${email}`);
  const { data: m, error } = await admin.from('workspace_members').select('workspace_id').eq('user_id', id).eq('role', 'client').single();
  if (error) throw error;
  const { error: pastErr } = await admin.from('past_clients').upsert({ workspace_id: m.workspace_id, user_id: id, email });
  if (pastErr) throw pastErr;
  const { error: delErr } = await admin.from('workspace_members').delete().eq('user_id', id).eq('role', 'client');
  if (delErr) throw delErr;
}

export async function cleanup(email: string): Promise<void> {
  // Invites first: accepted_by references auth.users without cascade. Memberships cascade from the user.
  const { error } = await admin.from('client_invites').delete().eq('email', email);
  if (error) throw error;
  const id = await findUserId(email);
  if (id) {
    const { error: delErr } = await admin.auth.admin.deleteUser(id);
    if (delErr) throw delErr;
  }
}

type PlanSet = Omit<WorkoutDoc['blocks'][number]['exercises'][number]['sets'][number], 'id'>;

const NO_EXTRA = { targetDurationS: null, targetDistanceM: null, note: null };
const squatSet = (restSeconds: number): PlanSet => ({
  ...NO_EXTRA,
  setType: 'normal',
  targetRepsMin: 8,
  targetRepsMax: 8,
  targetWeightKg: 60,
  toFailure: false,
  restSeconds,
});

type PlanBlock = {
  kind: 'straight' | 'superset' | 'choice';
  /** The section heading the block sits under (consecutive blocks with the same name share one section). */
  section?: string;
  exercises: Array<{ name: string; sets: PlanSet[]; eachSide?: boolean; weightPerSide?: boolean; substitutes?: Array<{ name: string; sets: PlanSet[] }> }>;
};

/**
 * What the coach does on the dashboard: save a library workout `name` with these blocks (built-in exercises looked
 * up by name), put it on Day 1 of a 1-week program "E2E Program", and assign that to the client starting today in
 * this Mac's time zone (the simulator's). Clears earlier E2E rows first, so it can be rerun.
 */
async function assignWorkout(
  email: string,
  name: string,
  blocks: PlanBlock[],
  /** More program days (1 = Monday of this week): each gets its own copy of the workout, and the program starts on Monday. */
  days?: ReadonlyArray<{ name: string; day: number }>,
): Promise<void> {
  await cleanupWorkouts();
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`No user with email ${email}`);
  const coach = await coachClient();
  try {
    const { data: ws, error: wsErr } = await coach.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
    if (wsErr) throw wsErr;
    const names = [...new Set(blocks.flatMap((b) => b.exercises.flatMap((e) => [e.name, ...(e.substitutes ?? []).map((x) => x.name)])))];
    const { data: found, error: exErr } = await coach
      .from('exercises')
      .select('id, name, tracking_type')
      .eq('source', 'builtin')
      .in('name', names);
    if (exErr) throw exErr;
    const byName = new Map(found.map((e) => [e.name, e]));
    const missing = names.filter((n) => !byName.has(n));
    if (missing.length > 0) throw new Error(`${missing.join(', ')} not found (run pnpm import:exercises)`);

    const sectionIds = new Map<string, string>();
    for (const b of blocks) if (b.section && !sectionIds.has(b.section)) sectionIds.set(b.section, randomUUID());
    const makeDoc = (docName: string): WorkoutDoc => ({
      id: randomUUID(),
      name: docName,
      notes: null,
      sections: [...sectionIds].map(([sectionName, id]) => ({ id, name: sectionName })),
      blocks: blocks.map((b) => ({
        id: randomUUID(),
        sectionId: b.section ? (sectionIds.get(b.section) ?? null) : null,
        kind: b.kind,
        exercises: b.exercises.map((e) => {
          const ex = byName.get(e.name)!;
          return {
            id: randomUUID(),
            exerciseId: ex.id,
            exerciseName: ex.name,
            trackingType: ex.tracking_type,
            note: null,
            ...(e.eachSide ? { eachSide: true } : {}),
            ...(e.weightPerSide ? { weightPerSide: true } : {}),
            sets: e.sets.map((s) => ({ ...s, id: randomUUID() })),
            substitutes: (e.substitutes ?? []).map((sub) => {
              const subEx = byName.get(sub.name)!;
              return {
                id: randomUUID(),
                exerciseId: subEx.id,
                exerciseName: subEx.name,
                trackingType: subEx.tracking_type,
                note: null,
                sets: sub.sets.map((x) => ({ ...x, id: randomUUID() })),
              };
            }),
          };
        }),
      })),
    });
    const slots: Array<{ workoutId: string; day: number }> = [];
    for (const d of days ?? [{ name, day: 1 }]) {
      const { data: id, error: saveErr } = await coach.rpc('save_workout', { p_workspace_id: ws.id, p_doc: makeDoc(d.name) });
      if (saveErr) throw saveErr;
      slots.push({ workoutId: id, day: d.day });
    }

    const programId = randomUUID();
    const { error: progErr } = await coach.from('programs').insert({ id: programId, workspace_id: ws.id, name: 'E2E Program', weeks: 1 });
    if (progErr) throw progErr;
    // workspace_id is copied from the program by a trigger (and isn't insertable); the generated type still lists it.
    type SlotInsert = Database['public']['Tables']['program_workouts']['Insert'];
    for (const sl of slots) {
      const slot = { program_id: programId, week: 1, day: sl.day, position: 0, workout_id: sl.workoutId } as Omit<
        SlotInsert,
        'workspace_id'
      > as SlotInsert;
      const { error: slotErr } = await coach.from('program_workouts').insert(slot);
      if (slotErr) throw slotErr;
    }

    const { error: assignErr } = await coach.rpc('assign_program', {
      p_assignment_id: randomUUID(),
      p_program_id: programId,
      p_client_id: clientId,
      p_start_date: days ? startOfWeek(localToday()) : localToday(),
    });
    if (assignErr) throw assignErr;
  } finally {
    await coach.auth.signOut();
  }
}

/** One straight block of Barbell Squat. */
const squat = (sets: PlanSet[]): PlanBlock[] => [{ kind: 'straight', exercises: [{ name: 'Barbell Squat', sets }] }];

/** A set with reps (and optionally kg) targets. */
const plan = (setType: PlanSet['setType'], reps: number | null, kg: number | null, restSeconds: number, toFailure = false): PlanSet => ({
  ...NO_EXTRA,
  setType,
  targetRepsMin: reps,
  targetRepsMax: reps,
  targetWeightKg: kg,
  toFailure,
  restSeconds,
});

/**
 * The week for the day-drag swap check (Luis #50): "E2E Mon" ... "E2E Sun" on Monday, Wednesday, Thursday, Friday and
 * Sunday of this week (Saturday is a rest day), no logs. `swap` sets the coach's switch (client_settings) on or off.
 * Local only; the seed client is client@demo.local.
 */
export async function seedDaySwap(email: string, swap: 'on' | 'off'): Promise<void> {
  await cleanupLogs(email);
  await assignWorkout(email, 'E2E Day', squat([squatSet(90)]), [
    { name: 'E2E Mon', day: 1 },
    { name: 'E2E Wed', day: 3 },
    { name: 'E2E Thu', day: 4 },
    { name: 'E2E Fri', day: 5 },
    { name: 'E2E Sun', day: 7 },
  ]);
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`No user with email ${email}`);
  const { error } = await admin.from('client_settings').update({ allow_workout_swap: swap === 'on' }).eq('user_id', clientId);
  if (error) throw error;
}

/** "E2E Upper": Barbell Squat, 8 reps @ 60 kg, then a drop to failure. */
export function assign(email: string): Promise<void> {
  return assignWorkout(email, 'E2E Upper', squat([squatSet(90), plan('drop', null, null, 0, true)]));
}

/** "E2E Log": Barbell Squat 3 × 8 @ 60 kg with 90 s rests, for the logging flows. Starts with no logs left over. */
export async function assignToday(email: string): Promise<void> {
  await cleanupLogs(email);
  await assignWorkout(email, 'E2E Log', squat([squatSet(90), squatSet(90), squatSet(90)]));
}

/**
 * "E2E Progress" today, for auto-progression: Barbell Squat 3 × 8–10 with no weight (its new program has Auto
 * progression on), after a finished log yesterday of 3 × 10 @ 60 kg, so the phone suggests 60 kg + 5 kg (lower body).
 */
export async function assignTodayProgression(email: string): Promise<void> {
  await cleanupLogs(email);
  const range = (): PlanSet => ({ ...plan('normal', 8, null, 90), targetRepsMax: 10 });
  await assignWorkout(email, 'E2E Progress', squat([range(), range(), range()]));
  await insertFinishedLog(email, 'E2E Yesterday', 1);
}

/** A finished log `name` for the client, `daysAgo` days back: Barbell Squat 3 × 10 @ 60 kg, every set done. */
async function insertFinishedLog(email: string, name: string, daysAgo: number): Promise<void> {
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`No user with email ${email}`);
  const { data: m, error: mErr } = await admin.from('workspace_members').select('workspace_id').eq('user_id', clientId).eq('role', 'client').single();
  if (mErr) throw mErr;
  const { data: ex, error: exErr } = await admin.from('exercises').select('id').eq('source', 'builtin').eq('name', 'Barbell Squat').single();
  if (exErr) throw exErr;
  const finished = new Date(Date.now() - daysAgo * 24 * 3600_000).toISOString();
  const logId = randomUUID();
  const { error: logErr } = await admin.from('workout_logs').insert({
    id: logId,
    workspace_id: m.workspace_id,
    client_id: clientId,
    name,
    status: 'completed',
    started_at: finished,
    finished_at: finished,
    last_activity_at: finished,
  });
  if (logErr) throw logErr;
  // workspace_id and client_id of the children are filled from the log by triggers.
  type BlockInsert = Database['public']['Tables']['log_blocks']['Insert'];
  type ExerciseInsert = Database['public']['Tables']['log_exercises']['Insert'];
  type SetInsert = Database['public']['Tables']['log_sets']['Insert'];
  const blockId = randomUUID();
  const { error: bErr } = await admin.from('log_blocks').insert({ id: blockId, log_id: logId, position: 0, kind: 'straight' } as BlockInsert);
  if (bErr) throw bErr;
  const leId = randomUUID();
  const { error: eErr } = await admin
    .from('log_exercises')
    .insert({ id: leId, block_id: blockId, log_id: logId, position: 0, exercise_id: ex.id } as ExerciseInsert);
  if (eErr) throw eErr;
  const sets = [0, 1, 2].map(
    (position) =>
      ({
        log_exercise_id: leId,
        log_id: logId,
        position,
        set_type: 'normal',
        target_reps_min: 8,
        target_reps_max: 10,
        actual_reps: 10,
        actual_weight_kg: 60,
        completed_at: finished,
      }) as SetInsert,
  );
  const { error: sErr } = await admin.from('log_sets').insert(sets);
  if (sErr) throw sErr;
}

/**
 * "E2E Mixed" today, for log-flow: (1) Barbell Squat W 20 kg × 10 rest 60, then 2 × 8 @ 60 kg rest 90;
 * (2) superset Pullups + Pushups, 2 rounds of 8 reps, rests A1 0 / A2 60; (3) Dumbbell Bicep Curl 2 × 12 @ 10 kg
 * rest 60, the second followed by drops of 7.5 kg and 5 kg to failure. Starts with no logs left over.
 */
export async function assignTodayMixed(email: string): Promise<void> {
  await cleanupLogs(email);
  const round = (rest: number) => [plan('normal', 8, null, rest), plan('normal', 8, null, rest)];
  await assignWorkout(email, 'E2E Mixed', [
    ...squat([plan('warmup', 10, 20, 60), squatSet(90), squatSet(90)]),
    {
      kind: 'superset',
      exercises: [
        { name: 'Pullups', sets: round(0) },
        { name: 'Pushups', sets: round(60) },
      ],
    },
    {
      kind: 'straight',
      exercises: [
        {
          name: 'Dumbbell Bicep Curl',
          sets: [plan('normal', 12, 10, 60), plan('normal', 12, 10, 60), plan('drop', null, 7.5, 0, true), plan('drop', null, 5, 0, true)],
        },
      ],
    },
  ]);
}

/**
 * "E2E Sections" today, for log-sections: section "Upper" holds an uneven superset, Pullups 3 × 8 (no rest) +
 * Pushups 2 × 8 (1:00 rest), so round 3 is Pullups alone and rests the block's 1:00; section "Finisher" is a
 * pick-one group of Barbell Squat 2 × 8 @ 60 kg or Dumbbell Bicep Curl 2 × 12 @ 10 kg. Starts with no logs left over.
 */
export async function assignTodaySections(email: string): Promise<void> {
  await cleanupLogs(email);
  const reps = (n: number, rest: number) => Array.from({ length: n }, () => plan('normal', 8, null, rest));
  await assignWorkout(email, 'E2E Sections', [
    {
      kind: 'superset',
      section: 'Upper',
      exercises: [
        { name: 'Pullups', sets: reps(3, 0) },
        { name: 'Pushups', sets: reps(2, 60) },
      ],
    },
    {
      kind: 'choice',
      section: 'Finisher',
      exercises: [
        { name: 'Barbell Squat', sets: [squatSet(60), squatSet(60)] },
        { name: 'Dumbbell Bicep Curl', sets: [plan('normal', 12, 10, 60), plan('normal', 12, 10, 60)] },
      ],
    },
  ]);
}

const LB = 0.45359237;
const lb = (n: number) => Math.round(n * LB * 1000) / 1000;

/**
 * "E2E Upper/Core" today, the simple-logging mock-ups: Warm-Up [Arm Circles 1 × 0:30]; Resistance Training
 * [superset 1: Dumbbell Bench Press 35/45/55/30 lb + Dumbbell Alternate Bicep Curl 3 sets (uneven), 1:00 round rest;
 * superset 2: Wide-Grip Lat Pulldown 85/115 lb (substitute Machine Assisted Pull Up 2 × 10 @ 40 lb) + Triceps
 * Pushdown 70/80 lb; Triceps Pushdown - Rope Attachment W 20 lb × 10, 40 lb × 12, drop 30 lb, drop 20 lb to
 * failure]; Finisher [pick one: Overhead Slam 2 × 12 @ 15 lb, Farmer's Walk, Medicine Ball Scoop Throw].
 */
export async function assignTodayMockup(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number, rest: number) => plan('normal', reps, lb(pounds), rest);
  await assignWorkout(email, 'E2E Upper/Core', [
    {
      kind: 'straight',
      section: 'Warm-Up',
      exercises: [{ name: 'Arm Circles', sets: [{ ...plan('normal', null, null, 0), targetDurationS: 30 }] }],
    },
    {
      kind: 'superset',
      section: 'Resistance Training',
      exercises: [
        { name: 'Dumbbell Bench Press', sets: [w(12, 35, 0), w(12, 45, 0), w(10, 55, 0), w(5, 30, 0)] },
        { name: 'Dumbbell Alternate Bicep Curl', sets: [w(12, 20, 60), w(12, 25, 60), w(12, 25, 60)] },
      ],
    },
    {
      kind: 'superset',
      section: 'Resistance Training',
      exercises: [
        {
          name: 'Wide-Grip Lat Pulldown',
          sets: [w(12, 85, 0), w(12, 115, 0)],
          substitutes: [{ name: 'Machine Assisted Pull Up', sets: [w(10, 40, 0), w(10, 40, 0)] }],
        },
        { name: 'Triceps Pushdown', sets: [w(12, 70, 60), w(12, 80, 60)] },
      ],
    },
    {
      kind: 'straight',
      section: 'Resistance Training',
      exercises: [
        {
          name: 'Triceps Pushdown - Rope Attachment',
          sets: [plan('warmup', 10, lb(20), 60), w(12, 40, 60), plan('drop', null, lb(30), 0), plan('drop', null, lb(20), 0, true)],
        },
      ],
    },
    {
      kind: 'choice',
      section: 'Finisher',
      exercises: [
        { name: 'Overhead Slam', sets: [w(12, 15, 30), w(12, 15, 30)] },
        { name: "Farmer's Walk", sets: [{ ...plan('normal', null, null, 60), targetDistanceM: 40 }, { ...plan('normal', null, null, 60), targetDistanceM: 40 }] },
        { name: 'Medicine Ball Scoop Throw', sets: [w(10, 10, 30), w(10, 10, 30)] },
      ],
    },
  ]);
}

/**
 * A finished log yesterday for the demo client, so "Last: 55 lb × 10" shows: each exercise's sets as (reps, kg),
 * in one straight block per exercise.
 */
async function finishedLogYesterday(email: string, exercises: Array<{ name: string; sets: Array<[number, number]> }>): Promise<void> {
  const clientId = (await findUserId(email))!;
  const { data: m, error: mErr } = await admin.from('workspace_members').select('workspace_id').eq('user_id', clientId).eq('role', 'client').single();
  if (mErr) throw mErr;
  const finished = new Date(Date.now() - 24 * 3600_000).toISOString();
  const logId = randomUUID();
  const { error: logErr } = await admin.from('workout_logs').insert({
    id: logId,
    workspace_id: m.workspace_id,
    client_id: clientId,
    name: 'E2E Yesterday',
    status: 'completed',
    started_at: finished,
    finished_at: finished,
    last_activity_at: finished,
  });
  if (logErr) throw logErr;
  type BlockInsert = Database['public']['Tables']['log_blocks']['Insert'];
  type ExerciseInsert = Database['public']['Tables']['log_exercises']['Insert'];
  type SetInsert = Database['public']['Tables']['log_sets']['Insert'];
  for (const [position, e] of exercises.entries()) {
    const { data: ex, error: exErr } = await admin.from('exercises').select('id').eq('source', 'builtin').eq('name', e.name).single();
    if (exErr) throw exErr;
    const blockId = randomUUID();
    const { error: bErr } = await admin.from('log_blocks').insert({ id: blockId, log_id: logId, position, kind: 'straight' } as BlockInsert);
    if (bErr) throw bErr;
    const leId = randomUUID();
    const { error: eErr } = await admin.from('log_exercises').insert({ id: leId, block_id: blockId, log_id: logId, position: 0, exercise_id: ex.id } as ExerciseInsert);
    if (eErr) throw eErr;
    const sets = e.sets.map(
      ([reps, kg], i) =>
        ({ log_exercise_id: leId, log_id: logId, position: i, set_type: 'normal', actual_reps: reps, actual_weight_kg: kg, completed_at: finished }) as SetInsert,
    );
    const { error: sErr } = await admin.from('log_sets').insert(sets);
    if (sErr) throw sErr;
  }
}

/**
 * "E2E Upper Body" today, the approved superset and less-text boards (SS1–SS5, LT1, LT2): Superset A [Hanging Leg Raise +
 * Toe Touchers, 3 × 12 reps, back to back]; Superset B [Dumbbell Bench Press each side 45/55/60/60 lb + Side Lateral
 * Raise 15/15/20 lb, rest 1:30]; Superset C [Seated Dumbbell Press + Hammer Curls]; Dumbbell Bench Press done instead
 * of the planned Barbell Bench Press (each side, a warm-up); pick one: Dumbbell Bicep Curl or Hammer Curls. Last time:
 * 55 lb × 10 bench, 15 lb × 12 raises.
 */
/** "E2E Trio": one superset of three exercises (colours 1 blue, 2 orange, 3 teal), for the logger-changes screenshots. */
export async function assignTodayTrio(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number, rest: number) => plan('normal', reps, lb(pounds), rest);
  await assignWorkout(email, 'E2E Trio', [
    {
      kind: 'superset',
      exercises: [
        { name: 'Dumbbell Bench Press', sets: [w(12, 45, 0), w(12, 45, 0), w(12, 45, 0)] },
        { name: 'Seated Cable Rows', sets: [w(12, 70, 0), w(12, 70, 0), w(12, 70, 0)] },
        { name: 'Side Lateral Raise', sets: [w(12, 15, 90), w(12, 15, 90), w(12, 15, 90)] },
      ],
    },
  ]);
}

/** The compact Preview's sample workout (workouts-preview-compact.yaml): a sample client name only. */
export const COMPACT_PREVIEW_WORKOUT = 'Client A - Full Body - Day 1';

/**
 * "Client A - Full Body - Day 1" today, for the compact Preview (head coach, 9 Dec): 10 exercises, 24 sets. Warm-Up
 * is a superset of four, three of them "each side"; Main has two supersets and two straight exercises. A finished log
 * yesterday gives "Last: …" on three rows.
 */
export async function assignTodayCompact(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number, rest: number) => plan('normal', reps, lb(pounds), rest);
  const reps = (n: number, r: number, rest: number) => Array.from({ length: n }, () => plan('normal', r, null, rest));
  await assignWorkout(email, COMPACT_PREVIEW_WORKOUT, [
    {
      kind: 'superset',
      section: 'Warm-Up',
      exercises: [
        { name: 'Open Book', eachSide: true, sets: reps(1, 8, 0) },
        { name: 'Wall Slide', eachSide: true, sets: reps(1, 8, 0) },
        { name: 'Single-Leg Balance with Reach', eachSide: true, sets: reps(2, 12, 0) },
        { name: 'Jumping Jack', sets: reps(2, 12, 60) },
      ],
    },
    {
      kind: 'superset',
      section: 'Main',
      exercises: [
        { name: 'Barbell Squat', sets: [squatSet(0), squatSet(0), squatSet(0)] },
        { name: 'Pullups', sets: reps(3, 8, 90) },
      ],
    },
    // A long prescription (four different weights) beside its "Last: …".
    { kind: 'straight', section: 'Main', exercises: [{ name: 'Barbell Deadlift', sets: [w(10, 95, 90), w(8, 135, 90), w(6, 155, 90), w(4, 185, 90)] }] },
    {
      kind: 'superset',
      section: 'Main',
      exercises: [
        { name: 'Half-Kneeling Landmine Press', eachSide: true, sets: [w(10, 30, 0), w(10, 30, 0)] },
        { name: 'Dumbbell Bicep Curl', sets: [w(12, 25, 60), w(12, 25, 60)] },
      ],
    },
    { kind: 'straight', section: 'Main', exercises: [{ name: 'Dumbbell Walking Lunge', sets: [w(12, 15, 60), w(12, 15, 60), w(12, 15, 60), w(12, 15, 60)] }] },
  ]);
  await finishedLogYesterday(email, [
    { name: 'Barbell Squat', sets: [[8, 60]] },
    { name: 'Pullups', sets: [[10, 0]] },
    { name: 'Barbell Deadlift', sets: [[10, lb(40)]] },
  ]);
  // A sticker, so Today's Newest sticker tile shows its art (cleanupLogs clears it again).
  const clientId = (await findUserId(email))!;
  const { data: m, error: mErr } = await admin.from('workspace_members').select('workspace_id').eq('user_id', clientId).eq('role', 'client').single();
  if (mErr) throw mErr;
  const { error: stErr } = await admin.from('sticker_awards').insert({ client_id: clientId, workspace_id: m.workspace_id, sticker_key: 'minotaur' });
  if (stErr) throw stErr;
}

export async function assignTodaySupersets(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number, rest: number) => plan('normal', reps, lb(pounds), rest);
  const reps = (n: number) => Array.from({ length: n }, () => plan('normal', 12, null, 0));
  await assignWorkout(email, 'E2E Upper Body', [
    { kind: 'superset', exercises: [{ name: 'Hanging Leg Raise', sets: reps(3) }, { name: 'Toe Touchers', sets: reps(3) }] },
    {
      kind: 'superset',
      exercises: [
        { name: 'Dumbbell Bench Press', eachSide: true, sets: [w(12, 45, 0), w(10, 55, 0), w(12, 60, 0), w(12, 60, 0)] },
        { name: 'Side Lateral Raise', sets: [w(12, 15, 90), w(12, 15, 90), w(12, 20, 90)] },
      ],
    },
    {
      kind: 'superset',
      exercises: [
        { name: 'Seated Dumbbell Press', sets: [w(10, 30, 0), w(10, 30, 0)] },
        { name: 'Hammer Curls', sets: [w(12, 25, 60), w(12, 25, 60)] },
      ],
    },
    {
      kind: 'straight',
      exercises: [
        {
          name: 'Barbell Bench Press - Medium Grip',
          sets: [plan('warmup', 10, lb(45), 90), w(10, 95, 90), w(10, 95, 90), w(10, 95, 90)],
          substitutes: [{ name: 'Dumbbell Bench Press', sets: [plan('warmup', 10, lb(20), 90), w(10, 45, 90), w(10, 45, 90), w(10, 45, 90)] }],
        },
      ],
    },
    {
      kind: 'choice',
      exercises: [
        { name: 'Dumbbell Bicep Curl', sets: [w(12, 25, 60), w(12, 25, 60), w(12, 25, 60)] },
        { name: 'Hammer Curls', sets: [w(12, 25, 60), w(12, 25, 60), w(12, 25, 60)] },
      ],
    },
  ]);
  await finishedLogYesterday(email, [
    { name: 'Dumbbell Bench Press', sets: [[10, lb(55)], [10, lb(55)]] },
    { name: 'Side Lateral Raise', sets: [[12, lb(15)], [12, lb(15)]] },
  ]);
}

/**
 * "E2E Partner" today, for superset-partner.yaml: a superset of Seated Dumbbell Press (warm-up + 2 sets) and Hammer
 * Curls (3 sets, no warm-up, so its rounds 2 and 3 are one screen), then Barbell Squat. No rests, no earlier log.
 */
export async function assignTodayPartner(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number) => plan('normal', reps, lb(pounds), 0);
  await assignWorkout(email, 'E2E Partner', [
    {
      kind: 'superset',
      exercises: [
        { name: 'Seated Dumbbell Press', sets: [plan('warmup', 10, lb(15), 0), w(10, 30), w(10, 30)] },
        { name: 'Hammer Curls', sets: [w(12, 25), w(12, 25), w(12, 25)] },
      ],
    },
    { kind: 'straight', exercises: [{ name: 'Barbell Squat', sets: [w(8, 95)] }] },
  ]);
}

/**
 * "Upper body A" today, for the lock-screen card (Live Activity boards): Dumbbell Romanian Deadlift 4 × 45 lb × 10;
 * superset A (Dumbbell Bench Press 3 × 40 lb × 12, Seated Cable Rows 3 × 70 lb × 12); Triceps Pushdown 40 lb × 10
 * with a drop at 30 lb; Pushups × 12 (bodyweight); Plank 45 s; Running 1 mi; pick one of Sled Push / Air Bike.
 */
export async function assignTodayLockCard(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number) => plan('normal', reps, lb(pounds), 60);
  const timed = (s: number): PlanSet => ({ ...plan('normal', null, null, 0), targetDurationS: s });
  const far = (m: number): PlanSet => ({ ...plan('normal', null, null, 0), targetDistanceM: m });
  await assignWorkout(email, 'Upper body A', [
    { kind: 'straight', exercises: [{ name: 'Dumbbell Romanian Deadlift', sets: [w(10, 45), w(10, 45), w(10, 45), w(10, 45)] }] },
    {
      kind: 'superset',
      exercises: [
        { name: 'Dumbbell Bench Press', sets: [w(12, 40), w(12, 40), w(12, 40)] },
        { name: 'Seated Cable Rows', sets: [w(12, 70), w(12, 70), w(12, 70)] },
      ],
    },
    { kind: 'straight', exercises: [{ name: 'Triceps Pushdown', sets: [w(10, 40), plan('drop', 10, lb(30), 0)] }] },
    { kind: 'straight', exercises: [{ name: 'Pushups', sets: [plan('normal', 12, null, 60)] }] },
    { kind: 'straight', exercises: [{ name: 'Plank', sets: [timed(45)] }] },
    { kind: 'straight', exercises: [{ name: 'Running, Treadmill', sets: [far(1609.344)] }] },
    { kind: 'choice', exercises: [{ name: 'Sled Push', sets: [far(40)] }, { name: 'Air Bike', sets: [plan('normal', 20, null, 0)] }] },
  ]);
}

/**
 * "E2E Lower" today (build 10: LG5 coach watch, LG3 weight per side): Hanging Leg Raise 2 × 12; Leg Press (Weight per
 * side: 45, 60, 60 lb / side × 12); a superset of Barbell Squat 3 × 12 @ 95 lb and Seated Dumbbell Press 3 × 10 @ 30 lb.
 * After a finished Leg Press yesterday (55 lb / side × 10), so Last time shows per side too.
 */
export async function assignTodayLower(email: string): Promise<void> {
  await cleanupLogs(email);
  const w = (reps: number, pounds: number, rest: number) => plan('normal', reps, lb(pounds), rest);
  await assignWorkout(email, 'E2E Lower', [
    { kind: 'straight', exercises: [{ name: 'Hanging Leg Raise', sets: [plan('normal', 12, null, 60), plan('normal', 12, null, 60)] }] },
    { kind: 'straight', exercises: [{ name: 'Leg Press', weightPerSide: true, sets: [w(12, 45, 90), w(12, 60, 90), w(12, 60, 90)] }] },
    {
      kind: 'superset',
      exercises: [
        { name: 'Barbell Squat', sets: [w(12, 95, 0), w(12, 95, 0), w(12, 95, 0)] },
        { name: 'Seated Dumbbell Press', sets: [w(10, 30, 90), w(10, 30, 90), w(10, 30, 90)] },
      ],
    },
  ]);
  await finishedLogYesterday(email, [{ name: 'Leg Press', sets: [[10, lb(55)], [10, lb(55)]] }]);
}

/** The demo client's workout scheduled today (the newest), as the coach's session page loads it. */
async function todaysWorkout(coach: CoachClient, clientId: string): Promise<WorkoutDoc> {
  const { data, error } = await coach
    .from('workouts')
    .select(WORKOUT_TREE_SELECT)
    .eq('client_id', clientId)
    .eq('scheduled_on', localToday())
    .order('created_at', { ascending: false })
    .limit(1)
    .single();
  if (error) throw error;
  return workoutRowToDoc(data as unknown as WorkoutTreeRow);
}

/** The coach starts today's workout for the client on the website (his iPad): the phone has no copy of it. */
export async function coachStart(email: string): Promise<void> {
  if (email.toLowerCase() !== DEMO_CLIENT) throw new Error(`coach session helpers only drive ${DEMO_CLIENT}`);
  const clientId = await findUserId(DEMO_CLIENT);
  if (!clientId) throw new Error(`Seed client ${DEMO_CLIENT} not found (run pnpm db:reset).`);
  const coach = await coachClient();
  const workout = await todaysWorkout(coach, clientId);
  const doc = { ...startLogFromWorkout(workout, randomUUID, new Date().toISOString()), revision: 1 };
  await coachSave(coach, clientId, doc);
}

/**
 * The coach ticks the next open set of block `block` (0-based, in workout order) with its planned numbers, as he would
 * on the session page. Saves a new revision, so the log's row changes (Realtime).
 */
export async function coachTick(email: string, block: string): Promise<void> {
  const { clientId, logId } = await inProgressLog(email);
  const coach = await coachClient();
  const doc = await coachDoc(coach, logId);
  const b = doc.blocks[Number(block)];
  if (!b) throw new Error(`No block ${block}`);
  // A superset goes round by round: the exercise with the fewest ticks first.
  const open = b.exercises
    .map((e) => ({ e, done: e.sets.filter((x) => x.completedAt !== null).length, set: e.sets.find((x) => x.completedAt === null) }))
    .filter((x) => x.set)
    .sort((x, y) => x.done - y.done)[0];
  if (!open?.set) throw new Error(`Block ${block} has no open set`);
  const set = open.set;
  const ticked = completeSet(
    updateActual(doc, set.id, { actualReps: set.actualReps ?? set.target.repsMin, actualWeightKg: set.actualWeightKg ?? set.target.weightKg }),
    set.id,
    new Date().toISOString(),
  );
  await coachSave(coach, clientId, ticked);
}

/** Deletes every coach task of the seed demo client (completions cascade). Nobody else's. */
export async function cleanupTasks(email: string): Promise<void> {
  if (email.toLowerCase() !== DEMO_CLIENT) throw new Error(`cleanup-tasks only clears ${DEMO_CLIENT}`);
  const id = await findUserId(DEMO_CLIENT);
  if (!id) throw new Error(`Seed client ${DEMO_CLIENT} not found (run pnpm db:reset).`);
  const { error } = await admin.from('client_tasks').delete().eq('client_id', id);
  if (error) throw error;
}

/**
 * The seed coach's tasks for the demo client (boards TK3, TK4), starting clean: an overdue photo, a daily walk, a physio
 * appointment next week with a note, and an intake form already done.
 */
export async function seedTasks(email: string): Promise<void> {
  await cleanupTasks(email);
  const clientId = (await findUserId(DEMO_CLIENT))!;
  const coachId = await findUserId('coach@demo.local');
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const today = localToday();
  // Every row names every column: a bulk insert fills the ones left out with null, not their defaults.
  const base = { workspace_id: ws.id, client_id: clientId, created_by: coachId ?? null, note: '', repeat: 'none', due_on: null as string | null };
  const { data, error } = await admin
    .from('client_tasks')
    .insert([
      { ...base, title: 'Send me a photo of your fridge', due_on: addDays(today, -2) },
      { ...base, title: 'Walk 8,000 steps daily', due_on: today, repeat: 'daily' },
      { ...base, title: 'Book a physio appointment', due_on: addDays(today, 6), note: 'Any clinic near work is fine.' },
      { ...base, title: 'Fill in the intake form' },
    ])
    .select('id, title');
  if (error) throw error;
  const intake = data.find((t) => t.title === 'Fill in the intake form')!;
  const done = await admin
    .from('client_task_completions')
    .insert({ task_id: intake.id, occurred_on: null, workspace_id: ws.id, client_id: clientId, completed_by: clientId });
  if (done.error) throw done.error;
}

/** The seed client: with CONSENT_CLIENT, the only accounts whose logs the flows may delete. */
const DEMO_CLIENT = 'client@demo.local';
/** Made and removed by the .maestro/consent flows. */
const CONSENT_CLIENT = 'e2e-consent@x.com';

/** Deletes every workout log of the seed demo client, or of the consent flows' own client (blocks, sets and comments cascade). Nobody else's. */
export async function cleanupLogs(email: string): Promise<void> {
  const who = email.toLowerCase();
  if (who !== DEMO_CLIENT && who !== CONSENT_CLIENT) throw new Error(`cleanup-logs only clears ${DEMO_CLIENT} and ${CONSENT_CLIENT}`);
  const id = await findUserId(who);
  if (!id) throw new Error(`Client ${who} not found (run pnpm db:reset for the seed client).`);
  const { error } = await admin.from('workout_logs').delete().eq('client_id', id);
  if (error) throw error;
  // What the logs earned goes too (awards go with their log), so every flow starts with an empty zoo book.
  for (const table of ['sticker_awards', 'personal_records', 'client_stats'] as const) {
    const { error: awardError } = await admin.from(table).delete().eq('client_id', id);
    if (awardError) throw awardError;
  }
}

/** The demo client's conversation id and the seed coach's id (messages are inserted as the coach, with the service role). */
async function demoChat(email: string): Promise<{ conversationId: string | null; clientId: string; coachId: string }> {
  if (email.toLowerCase() !== DEMO_CLIENT) throw new Error(`chat helpers only touch ${DEMO_CLIENT}`);
  const clientId = await findUserId(DEMO_CLIENT);
  const coachId = await findUserId('coach@demo.local');
  if (!clientId || !coachId) throw new Error('Seed users not found (run pnpm db:reset).');
  const { data, error } = await admin.from('conversations').select('id').eq('client_id', clientId).maybeSingle();
  if (error) throw error;
  return { conversationId: data?.id ?? null, clientId, coachId };
}

/** The seed coach writes to the demo client (creates the conversation if needed). */
export async function coachMessage(email: string, body: string): Promise<void> {
  const { conversationId, clientId, coachId } = await demoChat(email);
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  let id = conversationId;
  if (!id) {
    const made = await admin.from('conversations').insert({ workspace_id: ws.id, client_id: clientId }).select('id').single();
    if (made.error) throw made.error;
    id = made.data.id;
  }
  // A trigger copies workspace_id from the conversation; the generated type just requires a value.
  const { error } = await admin.from('messages').insert({ conversation_id: id, workspace_id: ws.id, sender_id: coachId, body });
  if (error) throw error;
}

const E2E_GROUP = 'E2E Squad';

/** A group "E2E Squad" with the demo client and one message from the coach (replaces an earlier one). */
export async function seedGroup(email: string, body: string): Promise<void> {
  const { clientId, coachId } = await demoChat(email);
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  await cleanupGroups();
  const group = await admin.from('group_chats').insert({ workspace_id: ws.id, name: E2E_GROUP, created_by: coachId }).select('id').single();
  if (group.error) throw group.error;
  const member = await admin.from('group_chat_members').insert({ group_id: group.data.id, workspace_id: ws.id, user_id: clientId, added_by: coachId });
  if (member.error) throw member.error;
  const message = await admin.from('group_messages').insert({ group_id: group.data.id, workspace_id: ws.id, sender_id: coachId, body });
  if (message.error) throw message.error;
}

/**
 * Group admin check (2026-12-30): "Morning crew" with the seed coach, Priya (client, with a picture), Marco (no picture),
 * Nina (picture) and the demo client, who is the group's admin (`role` 'admin') or an ordinary member ('client').
 * Messages as in the drawing. The picture is the drawing's class photo (PHOTO env: a .webp file).
 */
export async function seedGroupAdmin(email: string, mode: string): Promise<void> {
  // mode: 'admin' | 'member' (the demo client's role); '-noicon' leaves the group without a picture.
  const role = mode.startsWith('admin') ? 'admin' : 'client';
  const { clientId, coachId } = await demoChat(email);
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  await admin.from('group_chats').delete().eq('workspace_id', ws.id).eq('name', 'Morning crew');
  const people = { priya: await ensureUser('priya@demo.local', 'Priya Shah'), marco: await ensureUser('marco@demo.local', 'Marco Rossi'), nina: await ensureUser('nina@demo.local', 'Nina Park') };
  for (const id of Object.values(people)) await admin.from('workspace_members').upsert({ workspace_id: ws.id, user_id: id, role: 'client' }, { onConflict: 'workspace_id,user_id', ignoreDuplicates: true });
  const photoFile: string = String(process.env.PHOTO ?? '');
  const photo = photoFile ? readFileSync(photoFile) : null;
  for (const id of [people.priya, people.nina]) {
    if (!photo) break;
    for (const name of ['avatar.webp', 'avatar-thumb.webp']) {
      const up = await admin.storage.from('avatars').upload(`${id}/${name}`, photo, { contentType: 'image/webp', upsert: true });
      if (up.error) throw up.error;
    }
    const u = await admin.from('profiles').update({ avatar_path: `${id}/avatar.webp` }).eq('id', id);
    if (u.error) throw u.error;
  }
  const group = await admin.from('group_chats').insert({ workspace_id: ws.id, name: 'Morning crew', created_by: coachId }).select('id').single();
  if (group.error) throw group.error;
  if (photo && !mode.endsWith('-noicon')) {
    const base = `${ws.id}/${group.data.id}/6f1d3c1e-8a52-4a3b-9c55-0d2f7b1e9a10`;
    for (const name of [`${base}.webp`, `${base}-thumb.webp`]) {
      const up = await admin.storage.from('group-chat-icons').upload(name, photo, { contentType: 'image/webp', upsert: true });
      if (up.error) throw up.error;
    }
    const ic = await admin.from('group_chats').update({ icon_path: `${base}.webp` }).eq('id', group.data.id);
    if (ic.error) throw ic.error;
  }
  const rows = [
    { user_id: clientId, role: role === 'admin' ? 'admin' : 'client' },
    { user_id: people.priya, role: role === 'admin' ? 'client' : 'admin' },
    { user_id: people.marco, role: 'client' },
    { user_id: people.nina, role: 'client' },
  ].map((r) => ({ group_id: group.data.id, workspace_id: ws.id, added_by: coachId, ...r }));
  const m = await admin.from('group_chat_members').insert(rows);
  if (m.error) throw m.error;
  const lines: [string, string][] = [
    [people.marco, 'Morning! Who’s in for Friday?'],
    [people.marco, 'I’ll be there at 6'],
    [people.nina, 'Me too. Back room?'],
    [clientId, 'Yes, back room. Bring a mat.'],
    [people.marco, 'Buy cheap supplements from my friend, DM me'],
    [coachId, 'Good work this week, everyone'],
  ];
  for (const [sender, body] of lines) {
    const r = await admin.from('group_messages').insert({ group_id: group.data.id, workspace_id: ws.id, sender_id: sender, body });
    if (r.error) throw r.error;
  }
}

/**
 * Chat search and Media (2026-12-30): the coach chat and the "E2E Squad" group each get a few messages with "rack" in
 * them, photos (some last month), one deleted message, and 60 later messages, so a search result sits beyond the newest
 * page and opens with "Show newer messages". Replaces what an earlier run left.
 */
export async function seedChatSearch(email: string): Promise<void> {
  await cleanupMessages(email);
  await coachMessage(email, 'Welcome to coaching');
  const { conversationId, clientId, coachId } = await demoChat(email);
  if (!conversationId) throw new Error('No conversation');
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  await seedGroup(email, 'Welcome to the squad');
  const { data: grp, error: gErr } = await admin.from('group_chats').select('id').eq('name', E2E_GROUP).single();
  if (gErr) throw gErr;
  const fixtures = join(__dirname, '../../web/e2e/fixtures');
  const upload = async (bucket: string, folder: string, file: string): Promise<string> => {
    const bytes = readFileSync(join(fixtures, file));
    const stem = `${folder}/${randomUUID()}`;
    for (const name of [`${stem}.jpg`, `${stem}-thumb.jpg`]) {
      const { error } = await admin.storage.from(bucket).upload(name, bytes, { contentType: 'image/jpeg' });
      if (error) throw error;
    }
    return `${stem}.jpg`;
  };
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  type Line = { from: string; body: string; photo?: string; days: number; deleted?: boolean };
  const coachLines: Line[] = [
    { from: coachId, body: 'Leg day plan: squat rack first, then lunges.', days: 40 },
    { from: clientId, body: 'Form check from today', photo: 'meal.jpg', days: 38 },
    { from: clientId, body: 'This message was deleted', days: 20, deleted: true },
    { from: clientId, body: 'Is the squat rack free on Monday?', days: 12 },
    { from: coachId, body: 'Yes, the rack is free from 6.', photo: 'progress-now.jpg', days: 12 },
    // Older photos, so Media shows a full row (drawing: 4+ photos); their words are never searched.
    { from: clientId, body: 'Lunch', photo: 'meal.jpg', days: 39 },
    { from: coachId, body: 'Bar path from the side', photo: 'progress-before.jpg', days: 41 },
  ];
  const groupLines: Line[] = [
    { from: coachId, body: 'Squat rack is booked for us on Saturday.', photo: 'progress-before.jpg', days: 35 },
    { from: clientId, body: 'See you at the rack!', days: 9 },
    { from: clientId, body: '', days: 8, deleted: true },
    { from: coachId, body: 'Great session today', photo: 'meal.jpg', days: 2 },
    { from: clientId, body: 'Lunch', photo: 'meal.jpg', days: 36 },
    { from: coachId, body: 'Bar path from the side', photo: 'progress-now.jpg', days: 37 },
  ];
  const write = async (table: 'messages' | 'group_messages', chat: string, folder: (from: string) => string, bucket: string, lines: Line[]) => {
    for (const l of lines) {
      const paths = l.photo ? [await upload(bucket, folder(l.from), l.photo)] : [];
      const row = table === 'messages'
        ? await admin.from('messages').insert({ conversation_id: chat, workspace_id: ws.id, sender_id: l.from, body: l.body, image_paths: paths }).select('id').single()
        : await admin.from('group_messages').insert({ group_id: chat, workspace_id: ws.id, sender_id: l.from, body: l.body || 'gone', image_paths: paths }).select('id').single();
      if (row.error) throw row.error;
      const change = l.deleted
        ? { created_at: ago(l.days), deleted_at: ago(l.days), image_paths: [], ...(table === 'group_messages' ? { body: '', deleted_by: l.from } : {}) }
        : { created_at: ago(l.days) };
      const { error } = await admin.from(table).update(change).eq('id', row.data.id);
      if (error) throw error;
    }
    for (let i = 0; i < 60; i += 1) {
      const from = i % 2 ? coachId : clientId;
      const row = table === 'messages'
        ? await admin.from('messages').insert({ conversation_id: chat, workspace_id: ws.id, sender_id: from, body: `Check-in ${i + 1}` }).select('id').single()
        : await admin.from('group_messages').insert({ group_id: chat, workspace_id: ws.id, sender_id: from, body: `Check-in ${i + 1}` }).select('id').single();
      if (row.error) throw row.error;
      const { error } = await admin.from(table).update({ created_at: ago(1 - i / 100) }).eq('id', row.data.id);
      if (error) throw error;
    }
  };
  await write('messages', conversationId, () => `${ws.id}/${conversationId}`, 'message-images', coachLines);
  // The group's welcome is older than every line here, and the member joined before all of them.
  const { error: jErr } = await admin.from('group_chat_members').update({ joined_at: ago(60) }).eq('group_id', grp.id);
  if (jErr) throw jErr;
  const { error: wErr } = await admin.from('group_messages').update({ created_at: ago(50) }).eq('group_id', grp.id);
  if (wErr) throw wErr;
  await write('group_messages', grp.id, (from) => `${ws.id}/${grp.id}/${from}`, 'group-chat-images', groupLines);
}

/** Deletes the e2e group (members and messages go with it). */
export async function cleanupGroups(): Promise<void> {
  const { error } = await admin.from('group_chats').delete().eq('name', E2E_GROUP);
  if (error) throw error;
}

/** Throws unless the demo client has sent a message with exactly this text. */
export async function assertReply(email: string, body: string): Promise<void> {
  const { conversationId, clientId } = await demoChat(email);
  if (!conversationId) throw new Error('No conversation');
  const { data, error } = await admin.from('messages').select('id').eq('conversation_id', conversationId).eq('sender_id', clientId).eq('body', body);
  if (error) throw error;
  if (data.length !== 1) throw new Error(`Expected exactly one client message "${body}", found ${data.length}`);
}

/** Throws unless the demo client has read every coach message. */
export async function assertRead(email: string): Promise<void> {
  const { conversationId, clientId, coachId } = await demoChat(email);
  if (!conversationId) throw new Error('No conversation');
  const [{ data: reads, error: e1 }, { data: last, error: e2 }] = await Promise.all([
    admin.from('conversation_reads').select('last_read_at').eq('conversation_id', conversationId).eq('user_id', clientId).maybeSingle(),
    admin.from('messages').select('created_at').eq('conversation_id', conversationId).eq('sender_id', coachId).order('created_at', { ascending: false }).limit(1),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const newest = last[0]?.created_at;
  if (!reads || (newest && Date.parse(reads.last_read_at) < Date.parse(newest))) throw new Error('The client has unread coach messages');
}

/** Deletes the demo client's conversation (messages and reads cascade). Nobody else's. */
export async function cleanupMessages(email: string): Promise<void> {
  const { conversationId } = await demoChat(email);
  if (!conversationId) return;
  const { error } = await admin.from('conversations').delete().eq('id', conversationId);
  if (error) throw error;
}

/**
 * The workout note of the client's latest finished log (the finish sheet writes "Felt: …" there), lines joined by
 * " | ". Waits up to 15 s for the phone's upload.
 */
export async function logNotes(email: string): Promise<string> {
  const id = await findUserId(email);
  if (!id) throw new Error(`No user with email ${email}`);
  for (let i = 0; i < 30; i += 1) {
    const { data, error } = await admin
      .from('workout_logs')
      .select('notes')
      .eq('client_id', id)
      .eq('status', 'completed')
      .order('started_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    if (data[0]) return (data[0].notes ?? '').split('\n').join(' | ');
    await new Promise((r) => setTimeout(r, 500));
  }
  return '';
}

// ---- Coach session logging (docs/superpowers/specs/2026-11-06-coach-session-logging-design.md) ----
// The seed coach drives the demo client's in-progress workout through the same RPCs as the coach website
// (take_over_workout_log, coach_save_workout_log, hand_back_workout_log), signed in with the anon key.

/** The demo client's id and their in-progress log, waiting up to 20 s for the phone's upload. */
async function inProgressLog(email: string): Promise<{ clientId: string; logId: string }> {
  if (email.toLowerCase() !== DEMO_CLIENT) throw new Error(`coach session helpers only drive ${DEMO_CLIENT}`);
  const clientId = await findUserId(DEMO_CLIENT);
  if (!clientId) throw new Error(`Seed client ${DEMO_CLIENT} not found (run pnpm db:reset).`);
  for (let i = 0; i < 40; i += 1) {
    const { data, error } = await admin.from('workout_logs').select('id').eq('client_id', clientId).eq('status', 'in_progress').limit(1);
    if (error) throw error;
    if (data[0]) return { clientId, logId: data[0].id };
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${DEMO_CLIENT} has no workout in progress`);
}

type CoachClient = Awaited<ReturnType<typeof coachClient>>;

/** The coach's copy of the log (what the website's session page loads). */
async function coachDoc(coach: CoachClient, logId: string): Promise<WorkoutLogDoc> {
  const { data, error } = await coach.from('workout_logs').select(LOG_TREE_SELECT).eq('id', logId).single();
  if (error) throw error;
  // The select string is built by concatenation, so supabase-js cannot infer its shape; LogTreeRow describes it.
  return logRowToDoc(data as unknown as LogTreeRow);
}

async function coachSave(coach: CoachClient, clientId: string, doc: WorkoutLogDoc): Promise<void> {
  const { data, error } = await coach.rpc('coach_save_workout_log', {
    p_client_id: clientId,
    p_doc: doc as unknown as Database['public']['Functions']['coach_save_workout_log']['Args']['p_doc'],
  });
  if (error) throw error;
  if ((data as { applied?: boolean } | null)?.applied !== true) throw new Error(`Coach save not applied: ${JSON.stringify(data)}`);
}

/** Takes over once the phone's ticked set has reached the server (waits up to 20 s), as a coach in the room would. */
export async function coachTakeOver(email: string): Promise<void> {
  const { logId } = await inProgressLog(email);
  for (let i = 0; i < 40; i += 1) {
    const { data, error } = await admin.from('workout_logs').select(LOG_TREE_SELECT).eq('id', logId).single();
    if (error) throw error;
    const doc = logRowToDoc(data as unknown as LogTreeRow);
    if (doc.blocks.some((b) => b.exercises.some((e) => e.sets.some((x) => x.completedAt !== null)))) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const coach = await coachClient();
  const { error } = await coach.rpc('take_over_workout_log', { p_log_id: logId });
  if (error) throw error;
}

/** The coach ticks the second set of the first exercise with 10 reps at 60 kg. */
export async function coachLogSet(email: string): Promise<void> {
  const { clientId, logId } = await inProgressLog(email);
  const coach = await coachClient();
  const doc = await coachDoc(coach, logId);
  const set = doc.blocks[0]?.exercises[0]?.sets[1];
  if (!set) throw new Error('The log has no second set');
  const now = new Date().toISOString();
  await coachSave(coach, clientId, completeSet(updateActual(doc, set.id, { actualReps: 10, actualWeightKg: 60 }), set.id, now));
}

export async function coachHandBack(email: string): Promise<void> {
  const { logId } = await inProgressLog(email);
  const coach = await coachClient();
  const { error } = await coach.rpc('hand_back_workout_log', { p_log_id: logId });
  if (error) throw error;
}

/** As if the coach stopped 21 minutes ago (activity is the server's clock, so the row is backdated). */
export async function coachIdle(email: string): Promise<void> {
  const { logId } = await inProgressLog(email);
  const { error } = await admin
    .from('workout_logs')
    .update({ last_activity_at: new Date(Date.now() - 21 * 60_000).toISOString() })
    .eq('id', logId);
  if (error) throw error;
}

/** The coach ticks every open set with its planned numbers and finishes the session. */
export async function coachFinish(email: string): Promise<void> {
  const { clientId, logId } = await inProgressLog(email);
  const coach = await coachClient();
  let doc = await coachDoc(coach, logId);
  const now = new Date().toISOString();
  for (const set of doc.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets))) {
    if (set.completedAt !== null) continue;
    doc = updateActual(doc, set.id, { actualReps: set.actualReps ?? set.target.repsMin, actualWeightKg: set.actualWeightKg ?? set.target.weightKg });
    doc = completeSet(doc, set.id, now);
  }
  const finished = finishLog(doc, now);
  if (finished.status !== 'completed') throw new Error('The coach could not finish the log');
  await coachSave(coach, clientId, finished);
}

/** Deletes every body scan (values cascade) and the goal of the seed demo client. Nobody else's. */
export async function cleanupScans(email: string): Promise<void> {
  if (email.toLowerCase() !== DEMO_CLIENT) throw new Error(`cleanup-scans only clears ${DEMO_CLIENT}`);
  const id = await findUserId(DEMO_CLIENT);
  if (!id) throw new Error(`Seed client ${DEMO_CLIENT} not found (run pnpm db:reset).`);
  const { error } = await admin.from('body_measurements').delete().eq('client_id', id);
  if (error) throw error;
  // Metrics entries (logged in the app or imported from Apple Health).
  const metrics = await admin.from('body_metrics').delete().eq('client_id', id);
  if (metrics.error) throw metrics.error;
  const goal = await admin.from('client_goals').delete().eq('client_id', id);
  if (goal.error) throw goal.error;
}

/**
 * Two coach-entered scans for the demo client (34 and 3 days ago): weight 82 kg then 80 kg, body fat 20% then 19%,
 * skeletal muscle 35 kg then 36 kg; and the coach's goal "Run a 5K under 30 minutes", 49 days away. Starts clean.
 */
export async function seedScans(email: string): Promise<void> {
  await cleanupScans(email);
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`User ${email} not found`);
  // The flow types pounds, so make that explicit rather than rely on the default.
  const { error: unitsErr } = await admin.from('profiles').update({ units: 'lb' }).eq('id', clientId);
  if (unitsErr) throw unitsErr;
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const coach = await coachClient();
  try {
    for (const [daysAgo, kg, fat, smm] of [[34, 82, 20, 35], [3, 80, 19, 36]] as const) {
      const measuredOn = addDays(localToday(), -daysAgo);
      const { error } = await coach.rpc('save_body_measurement', {
        p: { workspace_id: ws.id, client_id: clientId, measured_on: measuredOn, values: { weight_kg: kg, body_fat_pct: fat, smm_kg: smm } },
      });
      if (error) throw error;
    }
    const { error: goalErr } = await coach
      .from('client_goals')
      .insert({ workspace_id: ws.id, client_id: clientId, goal: 'Run a 5K under 30 minutes', target_date: addDays(localToday(), 49) });
    if (goalErr) throw goalErr;
  } finally {
    await coach.auth.signOut();
  }
}

/** Deletes every workout, program and assignment whose name starts with "E2E " (client copies first). */
export async function cleanupWorkouts(): Promise<void> {
  const demoId = await findUserId(DEMO_CLIENT);
  const steps = [
    () => admin.from('workouts').delete().like('name', 'E2E %').not('client_id', 'is', null),
    // assign-today-lock-card's "Upper body A" (lock-card.yaml): without this it stays on the demo client's Today all day.
    ...(demoId ? [() => admin.from('workouts').delete().eq('name', 'Upper body A').eq('client_id', demoId)] : []),
    // assign-today-compact's sample workout (workouts-preview-compact.yaml), named without the E2E prefix.
    () => admin.from('workouts').delete().eq('name', COMPACT_PREVIEW_WORKOUT),
    () => admin.from('program_assignments').delete().like('program_name', 'E2E %'),
    () => admin.from('programs').delete().like('name', 'E2E %'),
    () => admin.from('workouts').delete().like('name', 'E2E %'),
  ];
  for (const step of steps) {
    const { error } = await step();
    if (error) throw error;
  }
}

const DEMO_BUSINESS = 'Demo Coaching';

/** What the coach's profile page saves: the business name and bio (service role writes the same rows). */
export async function setCoachProfile(business: string, bio: string): Promise<void> {
  const coachId = await findUserId('coach@demo.local');
  if (!coachId) throw new Error('Seed coach coach@demo.local not found (run pnpm db:reset).');
  const { data: m, error } = await admin.from('workspace_members').select('workspace_id').eq('user_id', coachId).eq('role', 'owner').single();
  if (error) throw error;
  const { error: wsErr } = await admin.from('workspaces').update({ name: business }).eq('id', m.workspace_id);
  if (wsErr) throw wsErr;
  const { error: bioErr } = await admin.from('profiles').update({ bio }).eq('id', coachId);
  if (bioErr) throw bioErr;
}

// Finds the newest confirmation email for `email` in Mailpit (local mail catcher) and returns its verify link.
export async function confirmLink(email: string): Promise<string> {
  const base = localMailboxUrl(localStatus, localUrl(), process.env.MAILPIT_URL as string | undefined);
  const search = (await (await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as {
    messages: { ID: string }[];
  };
  for (const m of search.messages) {
    const msg = (await (await fetch(`${base}/api/v1/message/${m.ID}`)).json()) as { Text: string; HTML: string };
    const link = /https?:\/\/[^\s"<>]*\/auth\/v1\/verify\?[^\s"<>]+/.exec(`${msg.Text}\n${msg.HTML}`)?.[0];
    if (link) return link.replace(/&amp;/g, '&');
  }
  throw new Error(`No confirmation email found for ${email}`);
}

/**
 * A rest day for the demo client with one finished workout to repeat (smoke/rest-day-past.yaml): no logs or "E2E "
 * plans left, then "E2E Past Squat" finished two days ago, so Today shows the rest card's "+ Add a workout" and
 * its sheet lists that workout under Do a past workout. The seed client may swap (supabase/seed.sql client_settings).
 */
export async function seedRestDay(email: string): Promise<void> {
  await cleanupLogs(email);
  await cleanupWorkouts();
  await insertFinishedLog(email, 'E2E Past Squat', 2);
}

/**
 * How many sets of the client's workout in progress the server has as done, waiting up to `waitS` seconds for
 * `expected` (the phone uploads a second after a change, and retries with backoff while offline). Returns the count,
 * or "none" when the server has no workout in progress for them yet.
 */
export async function logSets(email: string, expected: string, waitS = 45): Promise<string> {
  const id = await findUserId(email);
  if (!id) throw new Error(`No user with email ${email}`);
  let last = 'none';
  for (let i = 0; i < waitS * 2; i += 1) {
    const { data, error } = await admin
      .from('workout_logs')
      .select('id')
      .eq('client_id', id)
      .eq('status', 'in_progress')
      .order('started_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    const log = data[0];
    if (log) {
      const { count, error: setErr } = await admin
        .from('log_sets')
        .select('id', { count: 'exact' })
        .limit(1)
        .eq('log_id', log.id)
        .not('completed_at', 'is', null);
      if (setErr) throw setErr;
      last = String(count ?? 0);
    } else last = 'none';
    if (last === expected) return last;
    await new Promise((r) => setTimeout(r, 500));
  }
  return last;
}

// ---- Offline switch (smoke/offline-sync.yaml) ----
// With E2E_PROXY_PORT set, `serve` also runs a plain TCP relay from 127.0.0.1:E2E_PROXY_PORT to the local Supabase
// API, and the app under test is bundled with that address (scripts/mobile-e2e.sh). net-down closes the relay and
// every open connection, so the app alone loses its server (the shared local stack keeps running for everyone else);
// net-up opens it again.
let relay: Server | null = null;
const relaySockets = new Set<Socket>();
/** net-hold: the app is online, but its new messages and meals are cut off before they reach the server. */
let holding = false;
const HELD = /^POST \/rest\/v1\/(messages|meals)\b/;
/** join-late: the join goes through at once, but its answer reaches the app 8 s later ("Joining..." stays up that long). */
let joinLate = false;
const JOIN = /^POST \/functions\/v1\/accept-invite\b/;
const JOIN_LATE_MS = 8000;

function relayTarget(): { host: string; port: number } {
  const u = new URL(localUrl());
  return { host: u.hostname, port: Number(u.port || 80) };
}

function openRelay(port: number): Promise<void> {
  const target = relayTarget();
  const server = createNetServer((client) => {
    const upstream = connect(target.port, target.host);
    for (const s of [client, upstream]) {
      relaySockets.add(s);
      s.on('close', () => relaySockets.delete(s));
      s.on('error', () => s.destroy());
    }
    client.on('data', (chunk: Buffer) => {
      const line = chunk.subarray(0, 64).toString('latin1');
      const held = holding && HELD.test(line);
      // The path only, never what is in it: a failed count can then be explained from the log.
      const post = /^POST (\/rest\/v1\/[\w/]+)/.exec(line);
      if (joinLate && JOIN.test(line)) {
        upstream.unpipe(client);
        setTimeout(() => {
          if (!client.destroyed && !upstream.destroyed) upstream.pipe(client);
        }, JOIN_LATE_MS);
      }
      if (post) console.log(`${new Date().toISOString()} relay ${held ? 'cut off' : 'passed'} ${post[1]}`);
      if (!held) return;
      // The server's side first: the pipe below still hands this same piece on, and it must not arrive.
      upstream.destroy();
      client.destroy();
    });
    client.pipe(upstream).pipe(client);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  relay = server;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

async function netSwitch(up: boolean): Promise<string> {
  const port = Number(process.env.E2E_PROXY_PORT);
  if (!port) throw new Error('net-up / net-down need the relay (run through scripts/mobile-e2e.sh).');
  if (up) {
    if (!relay) await openRelay(port);
    return 'up';
  }
  const server = relay;
  relay = null;
  if (server) {
    for (const s of relaySockets) s.destroy();
    relaySockets.clear();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  return 'down';
}

const BUDDY_EMAIL = 'community-buddy@demo.local';

/** The demo workspace and its community. */
async function demoCommunity(): Promise<{ workspaceId: string; communityId: string; coachId: string }> {
  const coachId = await findUserId('coach@demo.local');
  if (!coachId) throw new Error('Seed coach coach@demo.local not found (run pnpm db:reset).');
  const m = await admin.from('workspace_members').select('workspace_id').eq('user_id', coachId).eq('role', 'owner').single();
  if (m.error) throw m.error;
  const c = await admin.from('communities').select('id').eq('workspace_id', m.data.workspace_id).eq('is_default', true).single();
  if (c.error) throw c.error;
  return { workspaceId: m.data.workspace_id, communityId: c.data.id, coachId };
}

/** A post written straight into the table (the service role); the coach-post notification trigger still fires. */
async function communityPost(authorId: string, body: string): Promise<void> {
  const { workspaceId, communityId } = await demoCommunity();
  const { error } = await admin.from('community_posts').insert({ community_id: communityId, workspace_id: workspaceId, author_id: authorId, body });
  if (error) throw error;
}

/** A second client in the demo workspace ("Buddy Demo"), created on first use. */
async function buddyId(): Promise<string> {
  const existing = await findUserId(BUDDY_EMAIL);
  if (existing) return existing;
  const { workspaceId } = await demoCommunity();
  const u = await admin.auth.admin.createUser({
    email: BUDDY_EMAIL,
    password: randomBytes(16).toString('hex'),
    email_confirm: true,
    user_metadata: { first_name: 'Buddy', last_name: 'Demo' },
  });
  if (u.error) throw u.error;
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return u.data.user.id;
}

/** Removes what the community flows made: "E2E " posts (and their reports), the demo client's blocks, the buddy. */
async function communityCleanup(): Promise<void> {
  const { workspaceId } = await demoCommunity();
  const posts = await admin.from('community_posts').delete().eq('workspace_id', workspaceId).like('body', 'E2E %');
  if (posts.error) throw posts.error;
  const cards = await admin.from('community_posts').delete().eq('workspace_id', workspaceId).not('card', 'is', null);
  if (cards.error) throw cards.error;
  const blocks = await admin.from('community_blocks').delete().eq('workspace_id', workspaceId);
  if (blocks.error) throw blocks.error;
  const reports = await admin.from('community_reports').delete().eq('workspace_id', workspaceId);
  if (reports.error) throw reports.error;
  const buddy = await findUserId(BUDDY_EMAIL);
  if (buddy) await admin.auth.admin.deleteUser(buddy);
}

/** Removes every shared meal of Demo Coaching (client meals logged from them keep their numbers; the link clears). */
export async function cleanupCoachMeals(): Promise<void> {
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const del = await admin.from('coach_meals').delete().eq('workspace_id', ws.id);
  if (del.error) throw del.error;
}

/** The seed coach shares one meal with every client: Protein oats, 450 kcal, 35 g protein, 52 g carbs, 11 g fat. */
export async function seedCoachMeals(): Promise<void> {
  await cleanupCoachMeals();
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const { error } = await admin.from('coach_meals').insert({
    workspace_id: ws.id,
    name: 'Protein oats',
    calories: 450,
    protein_g: 35,
    carbs_g: 52,
    fat_g: 11,
    ingredients: '60 g rolled oats\n1 scoop whey (30 g)\n200 ml almond milk\nHandful of berries',
    how_to: 'Microwave oats and milk for 2 minutes, stir in the whey, top with berries.',
  });
  if (error) throw error;
}

/** "Protein oats" (with numbers) and "E2E Plain snack", a shared meal the coach typed no numbers for. */
export async function seedFilterMeals(): Promise<void> {
  await seedCoachMeals();
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const { error } = await admin.from('coach_meals').insert({ workspace_id: ws.id, name: 'E2E Plain snack', ingredients: '1 apple', how_to: 'Slice and serve.' });
  if (error) throw error;
}

const E2E_RECIPE = 'E2E Rice bowl';
const E2E_RECIPE_FOOD = 'E2E Rice';

/** Removes the E2E recipe (versions, ingredients and shares go with it) and its pantry food. Meals that logged it must be gone first (cleanup-food). */
export async function cleanupCoachRecipe(): Promise<void> {
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const del = await admin.from('recipes').delete().eq('workspace_id', ws.id).eq('name', E2E_RECIPE);
  if (del.error) {
    // The service role has no write grant on recipes (read only since N2): the recipe stays and seed-coach-recipe reuses it.
    if (del.error.code !== '42501') throw del.error;
    console.log(`Left "${E2E_RECIPE}" in place (no delete grant); seeding again reuses it.`);
    return;
  }
  const food = await admin.from('foods').delete().eq('workspace_id', ws.id).eq('kind', 'custom').eq('owner_role', 'coach').eq('name', E2E_RECIPE_FOOD);
  if (food.error) throw food.error;
}

/** The seed coach builds "E2E Rice bowl" (200 g of a 130 kcal/100 g food, makes 4, vegetarian, prep 10 min) and shares it with the client, through the same functions the website uses. */
export async function seedCoachRecipe(email: string): Promise<void> {
  await cleanupCoachRecipe();
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`User ${email} not found`);
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const coach = await coachClient();
  const existing = await admin.from('recipes').select('id').eq('workspace_id', ws.id).eq('name', E2E_RECIPE).is('deleted_at', null).limit(1).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) {
    const again = await coach.rpc('share_recipe', { p_recipe_id: existing.data.id, p_client_ids: [clientId] });
    if (again.error) throw again.error;
    return;
  }
  const food = await coach.rpc('save_custom_food', { p_food: { workspace_id: ws.id, name: E2E_RECIPE_FOOD, kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4 } });
  if (food.error) throw food.error;
  const id = randomUUID();
  const saved = await coach.rpc('save_recipe', {
    p_recipe: { workspace_id: ws.id, id, name: E2E_RECIPE, yield_servings: 4, how_to: '1. Cook the rice.\n2. Serve.', categories: ['vegetarian'], prep_minutes: 10, cook_minutes: 20 } as never,
    p_ingredients: [{ food_version_id: food.data, serving_label: 'g', quantity: 200 }] as never,
  });
  if (saved.error) throw saved.error;
  const shared = await coach.rpc('share_recipe', { p_recipe_id: id, p_client_ids: [clientId] });
  if (shared.error) throw shared.error;
}

const E2E_MEAL_PLAN = 'E2E Meal plan';

const utcDay = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Ends the E2E meal plan's assignments yesterday (the website's "End plan"; meal plans have no delete grant for the service
 * role, so the plan itself stays and seeding again saves a new version of it). Run cleanup-food first for the meals.
 */
export async function cleanupMealPlan(): Promise<void> {
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const { data: plans, error } = await admin.from('meal_plans').select('id').eq('workspace_id', ws.id).eq('name', E2E_MEAL_PLAN);
  if (error) throw error;
  const live = await admin.from('client_meal_plans').select('id, starts_on, ends_on').in('plan_id', plans.map((p) => p.id)).neq('status', 'ended');
  if (live.error) throw live.error;
  if (live.data.length === 0) return;
  const coach = await coachClient();
  for (const a of live.data) {
    const start = new Date(`${a.starts_on}T00:00:00Z`).getTime() - 86_400_000;
    const last = new Date(Math.max(start, Date.now() - 86_400_000)).toISOString().slice(0, 10);
    const ended = await coach.rpc('end_meal_plan', { p_assignment_id: a.id, p_last_day: last < a.ends_on ? last : a.ends_on });
    if (ended.error) throw ended.error;
  }
}

/**
 * The seed coach saves "E2E Meal plan" (1-week cycle, run for 2 weeks from today) and assigns it to the client, through the
 * same functions the website uses: Lunch is "E2E Chicken bowl" on today's weekday and "E2E Tuna wrap" on the other days (so
 * Swap has a meal to choose), Dinner is "Client picks from recipe book" (650 kcal budget) every day. "E2E Rice bowl" is shared
 * with the client for the recipe book. The plan starts on the database's today (UTC).
 */
export async function seedMealPlan(email: string): Promise<void> {
  await cleanupMealPlan();
  await seedCoachRecipe(email);
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`User ${email} not found`);
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const today = utcDay();
  const todayDow = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const items = Array.from({ length: 7 }, (_, i) => i + 1).flatMap((day) => [
    day === todayDow
      ? { kind: 'quick', week: 1, day, slot: 'Lunch', position: 0, alt_group: null, name: 'E2E Chicken bowl', kcal: 520, protein: 45, carbs: 50, fat: 14 }
      : { kind: 'quick', week: 1, day, slot: 'Lunch', position: 0, alt_group: null, name: 'E2E Tuna wrap', kcal: 480, protein: 38, carbs: 45, fat: 12 },
    { kind: 'pick', week: 1, day, slot: 'Dinner', position: 0, alt_group: null, name: 'Pick from recipe book', kcal: 650, protein: 45, carbs: 60, fat: 20 },
  ]);
  const coach = await coachClient();
  const old = await admin.from('meal_plans').select('id').eq('workspace_id', ws.id).eq('name', E2E_MEAL_PLAN).limit(1).maybeSingle();
  if (old.error) throw old.error;
  const saved = await coach.rpc('save_meal_plan', { p_plan: { workspace_id: ws.id, ...(old.data ? { id: old.data.id } : {}), name: E2E_MEAL_PLAN, note: '', cycle_weeks: 1, items } as never });
  if (saved.error) throw saved.error;
  const planId = (saved.data as { plan_id: string }).plan_id;
  const assigned = await coach.rpc('assign_meal_plan', { p_plan_id: planId, p_client_ids: [clientId], p_starts_on: today, p_weeks: 2 });
  if (assigned.error) throw assigned.error;
}

/**
 * seed-meal-plan, then the client picks "E2E Rice bowl" (1 serving) for Dinner on Monday and Tuesday of the shopping week
 * (this week until Thursday, next week from Friday), so the shopping list has plan lines. Password demo-password-123.
 */
export async function seedShoppingPlan(email: string): Promise<void> {
  await seedMealPlan(email);
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`User ${email} not found`);
  const live = await admin.from('client_meal_plans').select('id, version_id').eq('client_id', clientId).neq('status', 'ended').order('created_at', { ascending: false }).limit(1).single();
  if (live.error) throw live.error;
  const recipe = await admin.from('recipes').select('id').eq('name', 'E2E Rice bowl').limit(1).single();
  if (recipe.error) throw recipe.error;
  const today = utcDay();
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
  const monday = new Date(`${today}T00:00:00Z`).getTime() + ((dow >= 4 ? 7 : 0) - dow) * 86_400_000;
  const key = (process.env.SUPABASE_ANON_KEY as string | undefined) ?? localPublicKey(localStatus);
  if (!key) throw new Error('Run local Supabase (pnpm db:start) or set SUPABASE_ANON_KEY.');
  const client = createClient<Database>(localUrl(), key, { auth: { persistSession: false } });
  const signedIn = await client.auth.signInWithPassword({ email, password: 'demo-password-123' });
  if (signedIn.error) throw new Error(`Client sign-in failed: ${signedIn.error.message}`);
  // A recipe left on a list by an earlier run would change the rows the flow taps.
  await clearShoppingRecipes(client);
  // The plan starts today, so a day of this week that has gone by has nothing to pick: start from today's weekday.
  const first = dow >= 4 ? 0 : dow;
  for (const n of [first, first + 1]) {
    const day = new Date(monday + n * 86_400_000).toISOString().slice(0, 10);
    const item = await admin.from('meal_plan_items').select('id').eq('version_id', live.data.version_id).eq('kind', 'pick').eq('day', n + 1).single();
    if (item.error) throw item.error;
    const picked = await client.rpc('pick_from_recipe_book', { p_assignment_id: live.data.id, p_day: day, p_plan_item_id: item.data.id, p_picks: [{ recipe_id: recipe.data.id, servings: 1 }] as never });
    if (picked.error) throw picked.error;
  }
}

/** Takes every added recipe off the signed-in client's lists (RLS: only their own). */
async function clearShoppingRecipes(client: Awaited<ReturnType<typeof signedInClient>>): Promise<void> {
  const cleared = await client.from('shopping_list_recipes').delete().gte('servings', 0);
  if (cleared.error) throw cleared.error;
}

/** For a flow that adds from the recipe page: the recipe must not be on a list yet. */
export async function cleanupShoppingRecipes(email: string): Promise<void> {
  await clearShoppingRecipes(await signedInClient(email));
}

/**
 * After seed-shopping-plan: the client puts "E2E Rice bowl" on the shopping week's Plan list for 6 servings (signed in,
 * so RLS applies), as the recipe page does.
 */
export async function seedShoppingRecipe(email: string): Promise<void> {
  const client = await signedInClient(email);
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`User ${email} not found`);
  const recipe = await admin.from('recipes').select('id, workspace_id').eq('name', E2E_RECIPE).is('deleted_at', null).limit(1).single();
  if (recipe.error) throw recipe.error;
  const week = { client_id: clientId, workspace_id: recipe.data.workspace_id, kind: 'plan', week_start: shoppingWeek(localToday()) };
  const made = await client.from('shopping_lists').insert(week);
  // 23505: the week's list is already there.
  if (made.error && made.error.code !== '23505') throw made.error;
  const list = await client.from('shopping_lists').select('id').eq('workspace_id', week.workspace_id).eq('kind', 'plan').eq('week_start', week.week_start).single();
  if (list.error) throw list.error;
  const added = await client.rpc('set_shopping_recipe', { p_list: list.data.id, p_recipe: recipe.data.id, p_servings: 6, p_untick: [] });
  if (added.error) throw added.error;
}

/** The seed client, signed in (RLS applies). */
async function signedInClient(email: string) {
  const key = (process.env.SUPABASE_ANON_KEY as string | undefined) ?? localPublicKey(localStatus);
  if (!key) throw new Error('Run local Supabase (pnpm db:start) or set SUPABASE_ANON_KEY.');
  const client = createClient<Database>(localUrl(), key, { auth: { persistSession: false } });
  const signedIn = await client.auth.signInWithPassword({ email, password: 'demo-password-123' });
  if (signedIn.error) throw new Error(`Client sign-in failed: ${signedIn.error.message}`);
  return client;
}

/** Deletes every meal (and meal photo) and the targets of the seed demo client. Nobody else's. */
export async function cleanupFood(email: string): Promise<void> {
  if (email.toLowerCase() !== DEMO_CLIENT) throw new Error(`cleanup-food only clears ${DEMO_CLIENT}`);
  const id = await findUserId(DEMO_CLIENT);
  if (!id) throw new Error(`Seed client ${DEMO_CLIENT} not found (run pnpm db:reset).`);
  const { data: meals, error } = await admin.from('meals').select('photo_path, photo_thumb_path').eq('client_id', id);
  if (error) throw error;
  const paths = meals.flatMap((m) => [m.photo_path, m.photo_thumb_path].filter((p): p is string => p !== null));
  if (paths.length > 0) await admin.storage.from('meal-photos').remove(paths);
  const del = await admin.from('meals').delete().eq('client_id', id);
  if (del.error) throw del.error;
  const targets = await admin.from('nutrition_targets').delete().eq('client_id', id);
  if (targets.error) throw targets.error;
}

/** Starts clean, then the demo coach's daily targets for the demo client: 2,000 kcal, 150 g protein, carbs and fat blank. */
export async function seedFoodTargets(email: string): Promise<void> {
  await cleanupFood(email);
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`User ${email} not found`);
  const { data: ws, error: wsErr } = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (wsErr) throw wsErr;
  const { error } = await admin
    .from('nutrition_targets')
    .insert({ workspace_id: ws.id, client_id: clientId, calories: 2000, protein_g: 150 });
  if (error) throw error;
}

// ---- Questionnaires (boards QN6, QN7): a fictional coach Luca with his own workspace, and his client Vera ----------

const FORM_COACH = 'luca.e2e@x.com';
const FORM_WORKSPACE = 'E2E Luca Coaching';
const FORM_NOTE = 'Hi Vera, a few questions so I can plan your training. About 10 min.';

/** A confirmed account (password e2e-password-123), made once. */
async function ensureUser(email: string, name: string): Promise<string> {
  const found = await findUserId(email);
  if (found) return found;
  await createUser(email, name);
  return (await findUserId(email))!;
}

/**
 * Coach Luca Bravo (owner of "E2E Luca Coaching", which gets the ready-made interview) and client Vera Kim (`email`),
 * then a fresh form: Vera's earlier forms are deleted and Luca sends the ready-made interview with a note. The service
 * role writes the row the website's Send writes (created_by Luca; the trigger copies the template).
 */
export async function seedForm(email: string): Promise<void> {
  const coachId = await ensureUser(FORM_COACH, 'Luca Bravo');
  const clientId = await ensureUser(email, 'Vera Kim');
  let { data: ws } = await admin.from('workspaces').select('id').eq('name', FORM_WORKSPACE).maybeSingle();
  if (!ws) {
    const made = await admin.from('workspaces').insert({ name: FORM_WORKSPACE }).select('id').single();
    if (made.error) throw made.error;
    ws = made.data;
    const members = await admin.from('workspace_members').insert([
      { workspace_id: ws.id, user_id: coachId, role: 'owner' },
      { workspace_id: ws.id, user_id: clientId, role: 'client' },
    ]);
    if (members.error) throw members.error;
  }
  const gone = await admin.from('client_forms').delete().eq('client_id', clientId);
  if (gone.error) throw gone.error;
  const { data: tpl, error: tplErr } = await admin.from('form_templates').select('id').eq('workspace_id', ws.id).eq('ready_made', true).single();
  if (tplErr) throw tplErr;
  const { error } = await admin.from('client_forms').insert({
    workspace_id: ws.id,
    client_id: clientId,
    filled_by: 'client',
    template_id: tpl.id,
    note: FORM_NOTE,
    created_by: coachId,
  } as Database['public']['Tables']['client_forms']['Insert']);
  if (error) throw error;
}

/** "<status> <progress> <answers>" of Vera's newest form, for the flows to check what the server has. */
export async function formStatus(email: string): Promise<string> {
  const clientId = await findUserId(email);
  if (!clientId) throw new Error(`No user with email ${email}`);
  const { data, error } = await admin.from('client_forms').select('id, status, progress').eq('client_id', clientId).order('created_at', { ascending: false }).limit(1).single();
  if (error) throw error;
  const { count } = await admin.from('client_form_answers').select('question_id', { count: 'exact' }).limit(1).eq('form_id', data.id);
  return `${data.status} ${data.progress} ${count ?? 0}`;
}

/** Deletes Luca's workspace (forms and answers cascade) and both accounts. */
export async function cleanupForm(email: string): Promise<void> {
  const { error } = await admin.from('workspaces').delete().eq('name', FORM_WORKSPACE);
  if (error) throw error;
  await cleanup(email);
  await cleanup(FORM_COACH);
}

/** The run's own simulator, so a second one can be on beside it; without it the only one that is on. */
const SIM: string = (process.env.E2E_SIM_UDID as string | undefined) ?? 'booted';

/**
 * Delivers a coach-message push to the run's simulator (xcrun simctl push), as the server would send it: title, body and
 * data { type: 'message', route: '/coach' }. `body` is the message text. Local only.
 */
function simPush(body: string): void {
  const payload = JSON.stringify({ aps: { alert: { title: 'Demo', body }, sound: 'default' }, type: 'message', route: '/coach' });
  // The run's own simulator (mobile-e2e.sh names it): with two simulators on, "booted" could be the other run's.
  execFileSync('xcrun', ['simctl', 'push', pushTarget(process.env.E2E_SIM_UDID as string | undefined), 'app.sovafit.client', '-'], {
    input: payload,
  });
}

/** Join consent (24 Dec 2026): the switch every phone reads. Local only; the flows put it back to off. */
async function consentSwitch(value: string): Promise<void> {
  if (value !== 'on' && value !== 'off') throw new Error('consent-switch takes on or off');
  const { error } = await admin.from('app_config').update({ join_consent_enabled: value === 'on' }).eq('id', true);
  if (error) throw error;
}

/** A fresh client of Demo Coaching (password e2e-password-123) with nothing agreed. Agreements go only with the account. */
async function consentClient(email: string, name: string): Promise<void> {
  await cleanup(email);
  await createUser(email, name);
  const userId = await findUserId(email);
  if (!userId) throw new Error(`No user with email ${email}`);
  const { workspaceId } = await demoCommunity();
  const { error } = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: userId, role: 'client' });
  if (error) throw error;
}

/**
 * What the server holds for this person: "<count> <sources> <now|late>", or "0". Late = agreed over 5 s before it was
 * saved (a yes kept on the phone). Waits up to 45 s for `expected` agreements.
 */
async function agreements(email: string, expected: string): Promise<string> {
  const userId = await findUserId(email);
  if (!userId) throw new Error(`No user with email ${email}`);
  let last = '0';
  for (let i = 0; i < 90; i += 1) {
    const { data, error } = await admin.from('user_agreements').select('source, agreed_at, recorded_at').eq('user_id', userId);
    if (error) throw error;
    if (data.length > 0) {
      const late = data.some((a) => Date.parse(a.recorded_at) - Date.parse(a.agreed_at) > 5000);
      last = `${data.length} ${[...new Set(data.map((a) => a.source))].sort().join('+')} ${late ? 'late' : 'now'}`;
    }
    if (String(data.length) === expected) return last;
    await new Promise((r) => setTimeout(r, 500));
  }
  return last;
}

/**
 * Everything the server holds from this person: "<messages> messages, <meals> meals, <finished> workouts, <n> sets".
 * Waits up to 45 s for `expected`; the caller asks again later to see that nothing arrived twice.
 */
async function sent(email: string, expected: string): Promise<string> {
  const id = await findUserId(email);
  if (!id) throw new Error(`No user with email ${email}`);
  let last = '';
  for (let i = 0; i < 90; i += 1) {
    const [messages, meals, logs, sets] = await Promise.all([
      admin.from('messages').select('id', { count: 'exact' }).limit(1).eq('sender_id', id),
      admin.from('meals').select('id', { count: 'exact' }).limit(1).eq('client_id', id),
      admin.from('workout_logs').select('id', { count: 'exact' }).limit(1).eq('client_id', id).eq('status', 'completed'),
      admin.from('log_sets').select('id', { count: 'exact' }).limit(1).eq('client_id', id).not('completed_at', 'is', null),
    ]);
    for (const r of [messages, meals, logs, sets]) if (r.error) throw new Error(`${r.error.code} ${r.error.message}`);
    last = `${messages.count} messages, ${meals.count} meals, ${logs.count} workouts, ${sets.count} sets`;
    if (last === expected) return last;
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`${new Date().toISOString()} sent: expected ${expected}; found ${last}`);
  return last;
}

/** Light or Dark and the text size of the booted simulator (iOS names: large is the default). */
function simLook(look: string, size: string): void {
  if (look !== 'light' && look !== 'dark') throw new Error('sim-look takes light or dark');
  if (!/^[a-z-]+$/.test(size)) throw new Error('sim-look: not a text size');
  execFileSync('xcrun', ['simctl', 'ui', SIM, 'appearance', look]);
  execFileSync('xcrun', ['simctl', 'ui', SIM, 'content_size', size]);
}

async function run(action: string, email: string, name: string): Promise<string | void> {
  if (action === 'confirmlink') return confirmLink(email);
  if (action === 'invitelink') return inviteLink(email, name);
  if (action === 'log-notes') return logNotes(email);
  if (action === 'form-status') return formStatus(email);
  // For log-sets the "name" is the expected count.
  if (action === 'log-sets') return logSets(email, name);
  if (action === 'agreements') return agreements(email, name);
  if (action === 'net-down') return netSwitch(false);
  if (action === 'net-up') {
    holding = false;
    joinLate = false;
    return netSwitch(true);
  }
  if (action === 'net-hold') {
    holding = true;
    return netSwitch(true);
  }
  if (action === 'join-late') {
    joinLate = true;
    return netSwitch(true);
  }
  if (action === 'sent') return sent(email, name);
  if (action === 'invite') await invite(email, name);
  else if (action === 'confirm') await confirm(email);
  else if (action === 'create-user') await createUser(email, name);
  else if (action === 'cleanup') await cleanup(email);
  else if (action === 'remove') await remove(email);
  else if (action === 'sim-push') simPush(email);
  // The "email" is on or off; then light or dark (the "name" is the text size).
  else if (action === 'consent-switch') await consentSwitch(email);
  else if (action === 'sim-look') simLook(email, name || 'large');
  else if (action === 'consent-client') await consentClient(email, name);
  else if (action === 'assign') await assign(email);
  else if (action === 'cleanup-workouts') await cleanupWorkouts();
  else if (action === 'assign-today') await assignToday(email);
  else if (action === 'seed-day-swap') await seedDaySwap(email, name === 'off' ? 'off' : 'on');
  else if (action === 'assign-today-mixed') await assignTodayMixed(email);
  else if (action === 'assign-today-sections') await assignTodaySections(email);
  else if (action === 'assign-today-partner') await assignTodayPartner(email);
  else if (action === 'assign-today-mockup') await assignTodayMockup(email);
  else if (action === 'assign-today-supersets') await assignTodaySupersets(email);
  else if (action === 'assign-today-compact') await assignTodayCompact(email);
  else if (action === 'assign-today-trio') await assignTodayTrio(email);
  else if (action === 'assign-today-progression') await assignTodayProgression(email);
  else if (action === 'assign-today-lock-card') await assignTodayLockCard(email);
  else if (action === 'cleanup-logs') await cleanupLogs(email);
  // For these two the "email" is the business name and the "name" is the bio.
  else if (action === 'coach-profile') await setCoachProfile(email, name);
  else if (action === 'coach-profile-reset') await setCoachProfile(DEMO_BUSINESS, '');
  else if (action === 'coach-message') await coachMessage(email, name);
  else if (action === 'seed-group') await seedGroup(email, name);
  else if (action === 'seed-group-admin') await seedGroupAdmin(email, name);
  else if (action === 'seed-chat-search') await seedChatSearch(email);
  else if (action === 'cleanup-groups') await cleanupGroups();
  else if (action === 'assert-reply') await assertReply(email, name);
  else if (action === 'assert-read') await assertRead(email);
  else if (action === 'cleanup-messages') await cleanupMessages(email);
  else if (action === 'seed-scans') await seedScans(email);
  else if (action === 'cleanup-scans') await cleanupScans(email);
  else if (action === 'seed-food-targets') await seedFoodTargets(email);
  else if (action === 'cleanup-food') await cleanupFood(email);
  else if (action === 'seed-coach-meals') await seedCoachMeals();
  else if (action === 'cleanup-coach-meals') await cleanupCoachMeals();
  else if (action === 'seed-filter-meals') await seedFilterMeals();
  else if (action === 'seed-coach-recipe') await seedCoachRecipe(email);
  else if (action === 'cleanup-coach-recipe') await cleanupCoachRecipe();
  else if (action === 'seed-meal-plan') await seedMealPlan(email);
  else if (action === 'seed-shopping-plan') await seedShoppingPlan(email);
  else if (action === 'seed-shopping-recipe') await seedShoppingRecipe(email);
  else if (action === 'cleanup-shopping-recipes') await cleanupShoppingRecipes(email);
  else if (action === 'cleanup-meal-plan') await cleanupMealPlan();
  else if (action === 'community-coach-post') await communityPost((await demoCommunity()).coachId, email);
  else if (action === 'community-buddy-post') await communityPost(await buddyId(), email);
  else if (action === 'community-cleanup') await communityCleanup();
  else if (action === 'coach-take-over') await coachTakeOver(email);
  else if (action === 'coach-log-set') await coachLogSet(email);
  else if (action === 'coach-hand-back') await coachHandBack(email);
  else if (action === 'coach-idle') await coachIdle(email);
  else if (action === 'coach-finish') await coachFinish(email);
  else if (action === 'assign-today-lower') await assignTodayLower(email);
  else if (action === 'coach-start') await coachStart(email);
  else if (action === 'seed-tasks') await seedTasks(email);
  else if (action === 'cleanup-tasks') await cleanupTasks(email);
  else if (action === 'coach-tick') await coachTick(email, name);
  else if (action === 'seed-form') await seedForm(email);
  else if (action === 'cleanup-form') await cleanupForm(email);
  else if (action === 'seed-rest-day') await seedRestDay(email);
  else throw new Error(`Unknown action ${action}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'serve') {
  const port = Number(args[0] ?? 54399);
  createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    const action = u.pathname.slice(1);
    if (action === 'health') return void res.writeHead(200).end('ok');
    // Which run started this helper (scripts/e2e-own.sh e2e_wait_helper): a run must not take another run's helper,
    // answering on the same port, for its own. It would drive that run's database.
    if (action === 'whoami') return void res.writeHead(200).end(process.env.E2E_HELPER_RUN ?? '');
    run(action, u.searchParams.get('email') ?? '', u.searchParams.get('name') ?? '')
      .then((out) => res.writeHead(200).end(out ?? 'ok'))
      .catch((e: unknown) => res.writeHead(500).end(e instanceof Error ? e.message : String(e)));
  }).listen(port, '127.0.0.1', () => console.log(`e2e helper listening on ${port}`));
  if (process.env.E2E_PROXY_PORT) {
    void netSwitch(true).then(
      () => console.log(`e2e relay ${process.env.E2E_PROXY_PORT} -> local Supabase`),
      (e: unknown) => {
        console.error(e);
        process.exit(1);
      },
    );
  }
} else if (cmd) {
  const [email, name] = args;
  if (!email) throw new Error(`Usage: e2e-helper.ts ${cmd} <email> [name]`);
  run(cmd, email, name ?? 'E2E Client').then(
    (out) => console.log(out ?? `${cmd} ok: ${email}`),
    (e: unknown) => {
      console.error(e);
      process.exit(1);
    },
  );
}
