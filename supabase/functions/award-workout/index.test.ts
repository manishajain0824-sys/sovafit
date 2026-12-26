import { assert, assertEquals, assertNotEquals } from '@std/assert';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  LOG_TREE_SELECT,
  STICKERS,
  addLogExercise,
  completeSet,
  emptyLog,
  finishLog,
  logRowToDoc,
  pickLadderAnimal,
  swapLogExercise,
  updateActual,
  weekKey,
  type AwardResult,
  type LogTreeRow,
  type Rng,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { createHandler } from './index.ts';
import { vouchForSession } from '../_shared/coach-session.test-helper.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PASSWORD = 'award-password-123';
const SECRET = 'test-award-secret';
const MIN = 60 * 1000;
// A fixed "now" in the middle of a week (Wed 16 Dec 2026, 12:00 UTC): tests that put logs minutes or hours ago must not
// straddle a UTC midnight or a Monday, which made them fail in the first hours of a day or week.
const PINNED_NOW = Date.parse('2026-12-16T12:00:00.000Z');
const pinnedNow = () => new Date(PINNED_NOW);

const admin: SupabaseClient = createClient(URL_, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const handlerWith = (rng: Rng = () => 0.5) => createHandler({ supabaseAdmin: admin, cronSecret: SECRET, rng, now: pinnedNow });

const uid = () => crypto.randomUUID().slice(0, 8);
const workspaceIds: string[] = [];
const userIds: string[] = [];

async function makeUser(label: string) {
  const email = `award-${label}-${uid()}@test.local`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  userIds.push(data.user.id);
  const c = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: session, error: signInError } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  // Coaches act through a session the website vouched for after two-step (database two-step).
  await vouchForSession(admin, session.session!.access_token);
  return { id: data.user.id, token: session.session!.access_token, client: c };
}

async function makeWorkspace(trackingType: 'weight_reps' | 'reps' = 'weight_reps') {
  const coach = await makeUser('coach');
  const { data, error } = await admin.from('workspaces').insert({ name: `Award ${uid()}` }).select('id').single();
  if (error) throw error;
  workspaceIds.push(data.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: data.id, user_id: coach.id, role: 'owner' });
  if (m.error) throw m.error;
  const { data: ex, error: exError } = await admin
    .from('exercises')
    .insert({ workspace_id: data.id, source: 'custom', name: `Bench ${uid()}`, tracking_type: trackingType })
    .select('id')
    .single();
  if (exError) throw exError;
  return { ws: data.id as string, coach, exerciseId: ex.id as string };
}

async function addClient(ws: string) {
  const c = await makeUser('client');
  const { error } = await admin.from('workspace_members').insert({ workspace_id: ws, user_id: c.id, role: 'client' });
  if (error) throw error;
  return c;
}

/** A log of one exercise with these sets (all done), finished `minutesAgo` minutes ago unless in progress. */
async function makeLog(
  ws: string,
  clientId: string,
  exerciseId: string,
  sets: Array<{ w: number; r: number }>,
  // trackingType: what the plan measured when it differs from the library kind (log_exercises.tracking_type).
  opts: { status?: 'completed' | 'in_progress'; minutesAgo?: number; trackingType?: 'weight_reps' | 'reps'; loggedBy?: string; finishedAt?: string } = {},
) {
  const status = opts.status ?? 'completed';
  const finished = opts.finishedAt ?? new Date(PINNED_NOW - (opts.minutesAgo ?? 10) * MIN).toISOString();
  const { data: log, error } = await admin
    .from('workout_logs')
    .insert({
      workspace_id: ws,
      client_id: clientId,
      name: 'Push day',
      status,
      started_at: new Date(Date.parse(finished) - 60 * MIN).toISOString(),
      finished_at: status === 'completed' ? finished : null,
      last_activity_at: finished,
      logged_by: opts.loggedBy ?? clientId,
    })
    .select('id')
    .single();
  if (error) throw error;
  const { data: block, error: bErr } = await admin
    .from('log_blocks')
    .insert({ log_id: log.id, position: 0, kind: 'straight' })
    .select('id')
    .single();
  if (bErr) throw bErr;
  const { data: le, error: eErr } = await admin
    .from('log_exercises')
    .insert({ block_id: block.id, position: 0, exercise_id: exerciseId, tracking_type: opts.trackingType ?? null })
    .select('id')
    .single();
  if (eErr) throw eErr;
  const { data: setRows, error: sErr } = await admin
    .from('log_sets')
    .insert(
      sets.map((s, i) => ({
        log_exercise_id: le.id,
        position: i,
        set_type: 'normal',
        actual_reps: s.r,
        actual_weight_kg: s.w,
        completed_at: finished,
      })),
    )
    .select('id');
  if (sErr) throw sErr;
  return { logId: log.id as string, setIds: setRows.map((r) => r.id as string) };
}

const five = (w: number, r = 10) => Array.from({ length: 5 }, () => ({ w, r }));
const weightOf = (key: string | undefined) => STICKERS.find((s) => s.key === key)?.weightKg ?? NaN;

function call(handler: ReturnType<typeof createHandler>, body: unknown, headers: Record<string, string> = {}) {
  return handler(
    new Request('http://localhost/award-workout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  );
}
const asUser = (token: string) => ({ authorization: `Bearer ${token}` });

async function awardRows(logId: string) {
  const { data, error } = await admin.from('awards').select('log_id, client_id, workspace_id, result').eq('log_id', logId);
  if (error) throw error;
  return data;
}
async function stickers(clientId: string) {
  const { data, error } = await admin
    .from('sticker_awards')
    .select('sticker_key, count, shiny, first_earned_at, last_earned_at, first_log_id')
    .eq('client_id', clientId)
    .order('sticker_key');
  if (error) throw error;
  return data;
}
async function queue(clientId: string) {
  const { data, error } = await admin
    .from('award_bonus_queue')
    .select('kind, sticker_key, value, earned_log_id')
    .eq('client_id', clientId)
    .order('seq');
  if (error) throw error;
  return data;
}
async function records(clientId: string) {
  const { data, error } = await admin
    .from('personal_records')
    .select('kind, value_kg, reps, log_id')
    .eq('client_id', clientId)
    .neq('kind', 'reps_at_weight')
    .order('kind');
  if (error) throw error;
  return data.map((r) => ({ ...r, value_kg: Number(r.value_kg) }));
}

async function cleanup() {
  for (const ws of workspaceIds.splice(0)) await admin.from('workspaces').delete().eq('id', ws);
  for (const id of userIds.splice(0)) await admin.auth.admin.deleteUser(id);
}

type OneStickerConfig = {
  one_sticker_from?: string | null;
  one_sticker_min_build?: number | null;
  ios_min_build?: number;
  sticker_set2_min_build?: number | null;
};
// The app_config row is shared by every test in this file and by other test files, so a write can meet a transient
// error (a lock, a dropped connection) or a concurrent writer: retry a few times instead of failing the test.
async function setOneSticker(values: OneStickerConfig) {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await admin.from('app_config').update(values).eq('id', true);
    if (!error) return;
    last = error;
    await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
  }
  throw last;
}
const setOneStickerFrom = (value: string | null) => setOneSticker({ one_sticker_from: value });

/**
 * A test against the database. `oneStickerFrom` is app_config.one_sticker_from for it (the cutoff of the one-sticker
 * rule): null by default (as the migration ships it), so the older tests check the old rule. The minimum-build gate is
 * met for the test (one_sticker_min_build 1, ios_min_build at least 1); everything is put back afterwards.
 */
// `stickerSet2MinBuild` is app_config.sticker_set2_min_build for the test: null (as shipped: set 2 off) by default.
function t(name: string, fn: () => Promise<void>, opts: { oneStickerFrom?: string | null; stickerSet2MinBuild?: number | null } = {}) {
  Deno.test({
    name,
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
      const { data, error } = await admin
        .from('app_config')
        .select('one_sticker_from, one_sticker_min_build, ios_min_build, sticker_set2_min_build')
        .single();
      if (error) throw error;
      const before = data as OneStickerConfig & { ios_min_build: number };
      await setOneSticker({
        one_sticker_from: opts.oneStickerFrom ?? null,
        one_sticker_min_build: 1,
        ios_min_build: Math.max(before.ios_min_build, 1),
        sticker_set2_min_build: opts.stickerSet2MinBuild ?? null,
      });
      try {
        await fn();
      } finally {
        // Put the row back first and always, even if cleanup fails, so one test never leaks config into the next.
        try {
          await setOneSticker(before);
        } finally {
          await cleanup();
        }
      }
    },
  });
}

t('a reps-only exercise the coach set to weight and reps counts its volume and PRs', async () => {
  const { ws, exerciseId } = await makeWorkspace('reps');
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60), { trackingType: 'weight_reps' });
  const award = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(award.volumeKg, 3000);
  assertEquals((await records(client.id)).length > 0, true, 'heaviest / e1RM records are kept');
});

t('a weight-and-reps exercise the coach set to reps only counts its added weight in the volume, but keeps no PR', async () => {
  const { ws, exerciseId } = await makeWorkspace('weight_reps');
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60), { trackingType: 'reps' });
  const award = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(award.volumeKg, 3000, 'added weight x reps counts for a bodyweight reps exercise (shared setLiftedKg)');
  assertEquals(await records(client.id), [], 'but no lifting PR: records still need weight and reps');
});

t('a caller with no valid JWT or secret gets 401', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60));
  const handler = handlerWith();
  assertEquals((await call(handler, { logId })).status, 401);
  assertEquals((await call(handler, { logId }, { authorization: `Bearer ${ANON}` })).status, 401, 'the anon key is no user');
  assertEquals((await call(handler, { logId }, { authorization: 'Bearer not-a-jwt' })).status, 401);
  assertEquals((await call(handler, { logId }, { 'x-award-secret': 'wrong' })).status, 401);
  const noSecret = createHandler({ supabaseAdmin: admin, cronSecret: '', now: pinnedNow });
  assertEquals((await call(noSecret, { logId }, { 'x-award-secret': '' })).status, 401, 'an unset secret opens nothing');
  assertEquals(await awardRows(logId), []);
});

t('a client sending recompute: true for their own log gets the stored award; only a coach or cron recomputes', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60));
  const first = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;

  const rpcs: string[] = [];
  const spy = new Proxy(admin, {
    get(target, prop) {
      if (prop === 'rpc') {
        return (name: string, args?: Record<string, unknown>) => {
          rpcs.push(name);
          return target.rpc(name, args);
        };
      }
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as SupabaseClient;
  const spied = createHandler({ supabaseAdmin: spy, cronSecret: SECRET, rng: () => 0.5, now: pinnedNow });

  const res = await call(spied, { logId, recompute: true }, asUser(client.token));
  assertEquals(res.status, 200);
  assertEquals((await res.json()) as AwardResult, first, 'the stored award, unchanged');
  assertEquals(rpcs.includes('apply_award'), false, "a client's recompute flag is ignored (no rewrite)");

  rpcs.length = 0;
  assertEquals((await call(spied, { logId, recompute: true }, { 'x-award-secret': SECRET })).status, 200);
  assertEquals(rpcs.includes('apply_award'), true, 'cron may still recompute');
});

t("another client's log gets 403, and so does the coach outside a recompute", async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const owner = await addClient(ws);
  const other = await addClient(ws);
  const { logId } = await makeLog(ws, owner.id, exerciseId, five(60));
  const handler = handlerWith();
  assertEquals((await call(handler, { logId }, asUser(other.token))).status, 403);
  assertEquals((await call(handler, { logId }, asUser(coach.token))).status, 403);
  assertEquals((await call(handler, { logId, recompute: true }, asUser(other.token))).status, 403);
  assertEquals(await awardRows(logId), []);
});

t('an in-progress log gets 409; a bad body 400; an unknown log 404', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60), { status: 'in_progress' });
  const handler = handlerWith();
  assertEquals((await call(handler, { logId }, asUser(client.token))).status, 409);
  assertEquals((await call(handler, { logId: 'nope' }, asUser(client.token))).status, 400);
  assertEquals((await call(handler, { logId: crypto.randomUUID() }, asUser(client.token))).status, 404);
  assertEquals(await awardRows(logId), []);
});

t('the same log twice gives one award and an identical response', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60)); // 3,000 kg: rabbit up to rhino
  const first = await call(handlerWith(() => 0.5), { logId }, asUser(client.token));
  assertEquals(first.status, 200);
  const a = (await first.json()) as AwardResult;
  // A new client: the animal is the seeded pick for this log id, the same one the phone previews.
  const pick = pickLadderAnimal(3000, [], logId)!;
  assertEquals(a.ladder, { key: pick.sticker.key, multiple: pick.multiple, isNew: true, count: 1, shiny: false });
  // One bonus per workout: the first-workout milestone; the first landmark waits for the next workout.
  assertEquals(a.milestone, 1);
  assertEquals(a.landmarks, []);
  assertEquals(a.prs, [], 'the first log of an exercise is a baseline');

  // A second call, even one whose rolls would all hit, returns the stored result.
  const second = await call(handlerWith(() => 0), { logId }, asUser(client.token));
  assertEquals(second.status, 200);
  assertEquals(await second.json(), a);

  const rows = await awardRows(logId);
  assertEquals(rows.length, 1);
  assertEquals(rows[0]!.client_id, client.id);
  assertEquals(rows[0]!.workspace_id, ws);
  const owned = await stickers(client.id);
  assertEquals(
    owned.map((s) => [s.sticker_key, s.count]),
    [[pick.sticker.key, 1]],
  );
  assertEquals((await queue(client.id)).map((q) => [q.kind, q.sticker_key]), [['landmark', 'chichen-itza']]);
  const { data: stats } = await admin.from('client_stats').select('workouts, streak, journey_week, streak_week').eq('client_id', client.id).single();
  const { data: log } = await admin.from('workout_logs').select('finished_at').eq('id', logId).single();
  // The streak's last week is the Monday of the workout's week (the profile's zone is UTC by default).
  assertEquals(stats, { workouts: 1, streak: 1, journey_week: 1, streak_week: weekKey(log!.finished_at as string, 'UTC') });
});

t('the catch-up secret can award; two concurrent calls give one award row and the same response', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60));
  // Different rolls on each side: if both wrote, the responses or the sticker counts would differ.
  const [p, c] = await Promise.all([
    call(handlerWith(() => 0), { logId }, asUser(client.token)),
    call(handlerWith(() => 0.999), { logId }, { 'x-award-secret': SECRET }),
  ]);
  assertEquals([p.status, c.status], [200, 200]);
  assertEquals(await p.json(), await c.json());
  assertEquals((await awardRows(logId)).length, 1);
  const owned = await stickers(client.id);
  assert(owned.every((s) => s.count === 1), 'every sticker granted once');
});

t('injected rolls are deterministic: 0 hits shiny and a drop, 0.5 hits neither', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const lucky = await addClient(ws);
  const plain = await addClient(ws);
  // A drop is only rolled when there is no other bonus: the first workout's milestone and the landmark it queued
  // are handed out first.
  const handler = handlerWith(() => 0.5);
  for (const minutesAgo of [40, 30]) {
    const { logId } = await makeLog(ws, lucky.id, exerciseId, five(60), { minutesAgo });
    assertEquals((await call(handler, { logId }, asUser(lucky.token))).status, 200);
  }
  const l1 = await makeLog(ws, lucky.id, exerciseId, five(60));
  const l2 = await makeLog(ws, plain.id, exerciseId, five(60));
  const a = (await (await call(handlerWith(() => 0), { logId: l1.logId }, asUser(lucky.token))).json()) as AwardResult;
  assertEquals(a.ladder?.shiny, true);
  assertEquals(a.drop, 'pink-river-dolphin');
  const b = (await (await call(handlerWith(() => 0.5), { logId: l2.logId }, asUser(plain.token))).json()) as AwardResult;
  assertEquals(b.ladder?.shiny, false);
  assertEquals(b.drop, null);
  const owned = await stickers(lucky.id);
  assertEquals(owned.find((s) => s.sticker_key === a.ladder?.key)?.shiny, true);
  assert(owned.some((s) => s.sticker_key === 'pink-river-dolphin'));
});

t('a password-only coach session (no two-step on the website) cannot ask for a recompute', async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60));
  const handler = handlerWith();
  assertEquals((await call(handler, { logId }, asUser(client.token))).status, 200);
  // A second sign-in of the same coach straight through Supabase: the database never vouched for this session.
  const { data: user } = await admin.auth.admin.getUserById(coach.id);
  const c = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await c.auth.signInWithPassword({ email: user.user!.email!, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  assertEquals((await call(handler, { logId, recompute: true }, asUser(signedIn.data.session!.access_token))).status, 403);
  // The coach's two-step session may.
  assertEquals((await call(handler, { logId, recompute: true }, asUser(coach.token))).status, 200);
});

t('a recompute after a coach correction lowers the PR and leaves the stickers alone', async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const base = await makeLog(ws, client.id, exerciseId, five(100, 5), { minutesAgo: 60 });
  const big = await makeLog(ws, client.id, exerciseId, five(120, 5), { minutesAgo: 10 });
  const handler = handlerWith(() => 0.5);
  assertEquals((await call(handler, { logId: base.logId }, asUser(client.token))).status, 200);
  const before = (await (await call(handler, { logId: big.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(before.prs.map((p) => p.kind).sort(), ['e1rm', 'heaviest']);
  assertEquals((await records(client.id)).find((r) => r.kind === 'heaviest'), {
    kind: 'heaviest',
    value_kg: 120,
    reps: 5,
    log_id: big.logId,
  });
  const stickersBefore = await stickers(client.id);
  const { data: statsBefore } = await admin.from('client_stats').select('pr_count, lifetime_volume_kg').eq('client_id', client.id).single();
  assertEquals(statsBefore, { pr_count: 2, lifetime_volume_kg: 5500 });

  // The coach fixes a typo: it was 70 kg, not 120.
  const { error } = await coach.client.rpc('correct_workout_log', {
    p_log_id: big.logId,
    p_sets: big.setIds.map((id) => ({ id, actualWeightKg: 70 })),
  });
  if (error) throw error;
  const res = await call(handler, { logId: big.logId, recompute: true }, asUser(coach.token));
  assertEquals(res.status, 200);
  const after = (await res.json()) as AwardResult;

  assertEquals(after.prs, [], 'the corrected log no longer sets a best');
  assertEquals(
    after.ladder,
    { ...before.ladder!, multiple: 1750 / weightOf(before.ladder?.key) },
    'the animal shown stays, with the new multiple',
  );
  assertEquals(after.drop, before.drop);
  assertEquals((await records(client.id)).find((r) => r.kind === 'heaviest'), {
    kind: 'heaviest',
    value_kg: 100,
    reps: 5,
    log_id: base.logId,
  });
  assertEquals(await stickers(client.id), stickersBefore, 'sticker_awards unchanged');
  const { data: statsAfter } = await admin.from('client_stats').select('pr_count, lifetime_volume_kg').eq('client_id', client.id).single();
  assertEquals(statsAfter, { pr_count: 0, lifetime_volume_kg: 4250 });
  const rows = await awardRows(big.logId);
  assertEquals(rows.length, 1);
  assertEquals((rows[0]!.result as AwardResult).prs, []);
  assertNotEquals(rows[0]!.result, before);
});

/**
 * The admin client with rpc calls recorded. The first `hold` award_inputs calls wait for each other, so that many
 * callers have all read the same history before any of them writes: the race the locks must settle.
 */
function spiedAdmin(hold: number) {
  const calls: Array<{ fn: string; data: unknown }> = [];
  let held: Array<() => void> = [];
  let loads = 0;
  const spy = new Proxy(admin, {
    get(target, prop, receiver) {
      if (prop !== 'rpc') return Reflect.get(target, prop, receiver);
      return async (fn: string, args: Record<string, unknown>) => {
        const res = await target.rpc(fn, args);
        calls.push({ fn, data: res.data });
        if (fn === 'award_inputs' && loads < hold) {
          loads += 1;
          if (loads === hold) {
            held.forEach((go) => go());
            held = [];
          } else {
            await new Promise<void>((go) => held.push(go));
          }
        }
        return res;
      };
    },
  });
  const statuses = () =>
    calls.filter((c) => c.fn === 'apply_award').map((c) => (c.data as { status: string }).status).sort();
  return { spy: spy as SupabaseClient, statuses };
}

t('the lock: two catch-up calls that both read before writing give one awarded and one existing', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60));
  const { spy, statuses } = spiedAdmin(2);
  const a = createHandler({ supabaseAdmin: spy, cronSecret: SECRET, rng: () => 0, now: pinnedNow });
  const b = createHandler({ supabaseAdmin: spy, cronSecret: SECRET, rng: () => 0.999, now: pinnedNow });
  const [ra, rb] = await Promise.all([
    call(a, { logId }, { 'x-award-secret': SECRET }),
    call(b, { logId }, { 'x-award-secret': SECRET }),
  ]);
  assertEquals([ra.status, rb.status], [200, 200]);
  assertEquals(statuses(), ['awarded', 'existing'], 'apply_award ran twice: the second found the first award');
  assertEquals(await ra.json(), await rb.json());
  assertEquals((await awardRows(logId)).length, 1);
  assert((await stickers(client.id)).every((s) => s.count === 1), 'every sticker granted once');
});

t('two workouts of one client awarded at once: one retries, and the stickers add up', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const l1 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 30 });
  const l2 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 20 });
  const { spy, statuses } = spiedAdmin(2);
  const handler = createHandler({ supabaseAdmin: spy, cronSecret: SECRET, rng: () => 0.5, now: pinnedNow });
  const [r1, r2] = await Promise.all([
    call(handler, { logId: l1.logId }, asUser(client.token)),
    call(handler, { logId: l2.logId }, asUser(client.token)),
  ]);
  assertEquals([r1.status, r2.status], [200, 200]);
  assertEquals(statuses(), ['awarded', 'awarded', 'conflict'], 'the second writer saw a stale sticker count and retried');
  const awards = [(await r1.json()) as AwardResult, (await r2.json()) as AwardResult];
  const expected = new Map<string, number>();
  for (const a of awards) {
    for (const key of [a.ladder?.key, a.drop, ...a.rare, ...a.landmarks]) {
      if (key) expected.set(key, (expected.get(key) ?? 0) + 1);
    }
  }
  const owned = await stickers(client.id);
  assertEquals(
    Object.fromEntries(owned.map((s) => [s.sticker_key, s.count])),
    Object.fromEntries(expected),
    'sticker counts are the sum of both awards',
  );
  // The retried award counts the first one: a second of the same animal is ×2.
  const [k1, k2] = awards.map((a) => a.ladder?.key);
  assertEquals(awards.map((a) => a.ladder?.count).sort(), k1 === k2 ? [1, 2] : [1, 1]);
});

t('a reopened and re-finished log is recomputed on the next call, and its stickers stay', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  await makeLog(ws, client.id, exerciseId, five(100, 5), { minutesAgo: 60 }).then(({ logId }) =>
    call(handlerWith(), { logId }, asUser(client.token)),
  );
  const log = await makeLog(ws, client.id, exerciseId, five(100, 5), { minutesAgo: 10 });
  const handler = handlerWith(() => 0.5);
  const first = (await (await call(handler, { logId: log.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(first.prs, []);
  assertEquals(first.volumeKg, 2500, 'the volume is stored with the award, for shared cards');
  assertEquals(first.summary?.metric, 'load', 'the Workout Summary is stored with the award, for shared cards');
  assertEquals(first.summary?.current, 2500);
  assertEquals(first.summaryExercises?.length, 1);
  const stickersBefore = await stickers(client.id);

  // The client reopens the workout, adds weight to the last set and finishes again: the phone's revision goes up.
  const { error: setError } = await admin.from('log_sets').update({ actual_weight_kg: 120 }).eq('id', log.setIds[4]!);
  if (setError) throw setError;
  const { error: logError } = await admin.from('workout_logs').update({ revision: 2 }).eq('id', log.logId);
  if (logError) throw logError;

  // Even a call whose rolls would all hit only recomputes.
  const res = await call(handlerWith(() => 0), { logId: log.logId }, asUser(client.token));
  assertEquals(res.status, 200);
  const after = (await res.json()) as AwardResult;
  assertEquals(after.prs.map((p) => p.kind).sort(), ['e1rm', 'heaviest']);
  // The Workout Summary follows the reopened log too (new total, new heaviest set).
  assertEquals(after.summary?.current, 2600);
  assertEquals(after.summaryExercises?.[0]?.now?.best?.weightKg, 120);
  // Same animal and rolls; only the multiple, the stored volume and the summary follow the new volume (2,600 kg).
  assertEquals(
    { ...after, prs: [] },
    {
      ...first,
      prs: [],
      volumeKg: 2600,
      summary: after.summary,
      summaryExercises: after.summaryExercises,
      ladder: first.ladder && { ...first.ladder, multiple: 2600 / weightOf(first.ladder.key) },
    },
    'same stickers, same rolls',
  );
  assertEquals(await stickers(client.id), stickersBefore, 'sticker_awards unchanged');
  assertEquals((await awardRows(log.logId))[0]!.result, after);
  const { data: row } = await admin.from('awards').select('log_revision').eq('log_id', log.logId).single();
  assertEquals(row, { log_revision: 2 });
  assertEquals(await (await call(handler, { logId: log.logId }, asUser(client.token))).json(), after, 'then stable');
});

t('a workout keeps its animal forever: a correction below it, then a re-finish, add no sticker', async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const first = await makeLog(ws, client.id, exerciseId, five(10, 1), { minutesAgo: 60 }); // 50 kg
  const log = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 10 }); // 3,000 kg
  const handler = handlerWith(() => 0.5);
  const a1 = (await (await call(handler, { logId: first.logId }, asUser(client.token))).json()) as AwardResult;
  const a2 = (await (await call(handler, { logId: log.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(a1.ladder?.key, pickLadderAnimal(50, [], first.logId)?.sticker.key);
  assertEquals(a2.ladder?.key, pickLadderAnimal(3000, [a1.ladder!.key], log.logId)?.sticker.key, 'the history counts');
  const stickersBefore = await stickers(client.id);

  // The coach corrects it down to 5 x 1 kg x 10 = 50 kg: below almost every animal.
  const { error } = await coach.client.rpc('correct_workout_log', {
    p_log_id: log.logId,
    p_sets: log.setIds.map((id) => ({ id, actualWeightKg: 1 })),
  });
  if (error) throw error;
  const res = await call(handlerWith(() => 0), { logId: log.logId, recompute: true }, asUser(coach.token));
  assertEquals(res.status, 200);
  const after = (await res.json()) as AwardResult;
  assertEquals(after.ladder, { ...a2.ladder!, multiple: 50 / weightOf(a2.ladder?.key) }, 'same animal, new multiple');
  assertEquals([a2.volumeKg, after.volumeKg], [3000, 50], 'the stored volume follows the correction');
  assertEquals(after.drop, a2.drop, 'no roll');
  assertEquals(await stickers(client.id), stickersBefore, 'no sticker added or taken');

  // Reopened and finished again: still the same animal, still no new sticker.
  const { error: logError } = await admin.from('workout_logs').update({ revision: 5 }).eq('id', log.logId);
  if (logError) throw logError;
  const again = (await (await call(handlerWith(() => 0), { logId: log.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(again.ladder?.key, a2.ladder?.key);
  assertEquals(await stickers(client.id), stickersBefore, 'one ladder sticker per workout');
  const { data: row } = await admin.from('awards').select('ladder_sticker_key').eq('log_id', log.logId).single();
  assertEquals(row, { ladder_sticker_key: a2.ladder!.key });
});

t('a client the coach removed gets 403 not_a_client and no award', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60));
  const { error } = await admin.from('workspace_members').delete().eq('workspace_id', ws).eq('user_id', client.id);
  if (error) throw error;
  const res = await call(handlerWith(), { logId }, asUser(client.token));
  assertEquals(res.status, 403);
  assertEquals((await res.json()).hint, 'not_a_client');
  assertEquals((await call(handlerWith(), { logId }, { 'x-award-secret': SECRET })).status, 403);
  assertEquals(await awardRows(logId), []);
});

t('one bonus per workout: the rest wait and come one per later workout, highest priority first; a retry or a recompute changes nothing', async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const handler = handlerWith(() => 0.5);
  const award = async (logId: string, token = client.token, body: Record<string, unknown> = {}) => {
    const res = await call(handler, { logId, ...body }, asUser(token));
    assertEquals(res.status, 200);
    return (await res.json()) as AwardResult;
  };
  const bonuses = (a: AwardResult) => [
    ...(a.milestone !== null ? [`milestone:${a.milestone}`] : []),
    ...a.landmarks.map((k) => `landmark:${k}`),
    ...a.rare.map((k) => `rare:${k}`),
    ...(a.drop ? [`drop:${a.drop}`] : []),
  ];

  // Workout 1 earns the milestone and the first landmark: the milestone now, the landmark waits.
  const w1 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 30 });
  const a1 = await award(w1.logId);
  assert(a1.ladder, 'every workout still gets its ladder animal');
  assertEquals(bonuses(a1), ['milestone:1']);
  assertEquals((await queue(client.id)).map((q) => q.sticker_key), ['chichen-itza']);

  // The same workout again (a retry, a coach correction, a re-finish) neither gives nor queues anything again.
  assertEquals(await award(w1.logId), a1);
  await award(w1.logId, coach.token, { recompute: true });
  const { error } = await admin.from('workout_logs').update({ revision: 3 }).eq('id', w1.logId);
  if (error) throw error;
  assertEquals(bonuses(await award(w1.logId)), ['milestone:1']);
  assertEquals((await queue(client.id)).map((q) => q.sticker_key), ['chichen-itza']);

  // Workout 2 earns nothing new: the waiting landmark is handed out, once.
  const w2 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 20 });
  const a2 = await award(w2.logId);
  assert(a2.ladder);
  assertEquals(bonuses(a2), ['landmark:chichen-itza']);
  assertEquals(await queue(client.id), []);
  const owned = await stickers(client.id);
  assertEquals(owned.find((s) => s.sticker_key === 'chichen-itza')?.count, 1, 'in the sticker book once it is given');

  // Workout 3: nothing to give, no lucky roll.
  const w3 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 10 });
  assertEquals(bonuses(await award(w3.logId)), []);
});

async function setAppConfig(values: { ios_min_build?: number; new_stickers_min_build?: number | null }) {
  const { error } = await admin.from('app_config').update(values).eq('id', true);
  if (error) throw error;
}

t('grants no dinosaur or Legend until every phone in use knows them (app_config), then does', async () => {
  const { data: before, error } = await admin.from('app_config').select('ios_min_build, new_stickers_min_build').single();
  if (error) throw error;
  try {
    const { ws, exerciseId } = await makeWorkspace();
    const client = await addClient(ws);
    // 5 sets of 0.2 kg × 1 = 1 kg: only the microraptor (1 kg) reaches.
    const tiny = Array.from({ length: 5 }, () => ({ w: 0.2, r: 1 }));

    await setAppConfig({ ios_min_build: 13, new_stickers_min_build: 14 });
    const off = await makeLog(ws, client.id, exerciseId, tiny, { minutesAgo: 30 });
    const offAward = (await (await call(handlerWith(), { logId: off.logId }, asUser(client.token))).json()) as AwardResult;
    assertEquals(offAward.ladder, null, 'build 13 phones are still allowed: no dinosaur');

    await setAppConfig({ ios_min_build: 14, new_stickers_min_build: 14 });
    const on = await makeLog(ws, client.id, exerciseId, tiny, { minutesAgo: 20 });
    const onAward = (await (await call(handlerWith(), { logId: on.logId }, asUser(client.token))).json()) as AwardResult;
    assertEquals(onAward.ladder?.key, 'microraptor');

    await setAppConfig({ ios_min_build: 14, new_stickers_min_build: null });
    const killed = await makeLog(ws, client.id, exerciseId, tiny, { minutesAgo: 10 });
    const killedAward = (await (await call(handlerWith(), { logId: killed.logId }, asUser(client.token))).json()) as AwardResult;
    assertEquals(killedAward.ladder, null, 'null turns them off');
    const ladderKeys = new Set(STICKERS.filter((s) => s.kind === 'ladder').map((s) => s.key));
    assertEquals((await stickers(client.id)).map((s) => s.sticker_key).filter((k) => ladderKeys.has(k)), ['microraptor']);
  } finally {
    await setAppConfig(before);
  }
});

// ---- one sticker per workout (20261128120000) ------------------------------------------------------------------

const LONG_AGO = '2000-01-01T00:00:00.000Z';
const ladderKeys = new Set(STICKERS.filter((s) => s.kind === 'ladder').map((s) => s.key));

t('under the one-sticker rule a waiting bonus takes the place of the animal, and a correction keeps it that way', async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const handler = handlerWith(() => 0.5);
  // Workout 1: the milestone is not a sticker, so the animal comes with it; the first landmark waits.
  const w1 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 30 });
  const a1 = (await (await call(handler, { logId: w1.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(a1.milestone, 1);
  assertNotEquals(a1.ladder, null);
  assertEquals((await queue(client.id)).map((q) => q.sticker_key), ['chichen-itza']);

  // Workout 2: the waiting landmark instead of an animal.
  const w2 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 20 });
  const a2 = (await (await call(handler, { logId: w2.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(a2.ladder, null);
  assertEquals(a2.landmarks, ['chichen-itza']);
  assertEquals(a2.oneSticker, true, 'the award records the rule it was given under');
  assertEquals(a1.oneSticker, true);
  assertEquals(await queue(client.id), []);
  const owned = await stickers(client.id);
  assertEquals(owned.filter((s) => s.first_log_id === w2.logId).map((s) => s.sticker_key), ['chichen-itza']);
  assertEquals(owned.reduce((n, s) => n + s.count, 0), 2, 'one sticker per workout');

  // A coach correction of workout 2 (a recompute): it still has no animal.
  const r = (await (await call(handlerWith(() => 0), { logId: w2.logId, recompute: true }, asUser(coach.token))).json()) as AwardResult;
  assertEquals(r.ladder, null);
  assertEquals(r.landmarks, ['chichen-itza']);
  assertEquals((await stickers(client.id)).reduce((n, s) => n + s.count, 0), 2);

  // The cutoff is cleared, then workout 2 is reopened and finished again (a new revision): it keeps its rule.
  await setOneStickerFrom(null);
  const { data: rev } = await admin.from('workout_logs').select('revision').eq('id', w2.logId).single();
  const bump = await admin.from('workout_logs').update({ revision: (rev!.revision as number) + 1 }).eq('id', w2.logId);
  if (bump.error) throw bump.error;
  const refinished = (await (await call(handler, { logId: w2.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(refinished.ladder, null);
  assertEquals(refinished.oneSticker, true);
  assertEquals((await stickers(client.id)).reduce((n, s) => n + s.count, 0), 2);
  await setOneStickerFrom(LONG_AGO);

  // Workout 3: nothing waiting, so the animal again, picked as if workout 2 had none (it is not in the history).
  const w3 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 10 });
  const a3 = (await (await call(handler, { logId: w3.logId }, asUser(client.token))).json()) as AwardResult;
  assertNotEquals(a3.ladder, null);
  assertNotEquals(a3.ladder?.key, a1.ladder?.key, 'still new animals first');
  assertEquals((await stickers(client.id)).filter((s) => ladderKeys.has(s.sticker_key)).length, 2);
}, { oneStickerFrom: LONG_AGO });

t('as shipped (one_sticker_from null) the rule is off: a waiting bonus comes with the animal', async () => {
  // (t() sets the cutoff to null, as the migration leaves it: one_sticker_per_workout.test.sql checks that.)
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const handler = handlerWith(() => 0.5);
  const w1 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 20 });
  await call(handler, { logId: w1.logId }, asUser(client.token));
  const w2 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 10 });
  const a2 = (await (await call(handler, { logId: w2.logId }, asUser(client.token))).json()) as AwardResult;
  assertNotEquals(a2.ladder, null);
  assertEquals(a2.landmarks, ['chichen-itza']);
});

t('a cutoff set before every phone has the reveal fix (ios_min_build below one_sticker_min_build) is not in force', async () => {
  // Both builds stay below new_stickers_min_build (14): at 14 or more the Legends are on, and a luck Legend (a hash of
  // the random log id) could take the bonus slot, which made this test fail by chance (flake, Dec 2026).
  await setOneSticker({ one_sticker_min_build: 3, ios_min_build: 2 });
  const gate = await admin.rpc('new_stickers_on');
  assertEquals(gate.data, false, 'the new stickers (and so the luck Legends) are off for this test');
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const handler = handlerWith(() => 0.5);
  const w1 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 20 });
  await call(handler, { logId: w1.logId }, asUser(client.token));
  const w2 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 10 });
  const a2 = (await (await call(handler, { logId: w2.logId }, asUser(client.token))).json()) as AwardResult;
  assertNotEquals(a2.ladder, null);
  assertEquals(a2.landmarks, ['chichen-itza']);
  assertEquals(a2.oneSticker, undefined);
}, { oneStickerFrom: LONG_AGO });

t('a workout finished before the cutoff and awarded late keeps the old rule: its animal and a bonus', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  const handler = handlerWith(() => 0.5);
  const w1 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 120 });
  const w2 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 90 });
  await call(handler, { logId: w1.logId }, asUser(client.token));
  await setOneStickerFrom(new Date(PINNED_NOW - 60 * MIN).toISOString());
  // The catch-up job reaches workout 2 only now, after the rule started: it was finished before, so the old rule.
  const a2 = (await (await call(handler, { logId: w2.logId }, { 'x-award-secret': SECRET })).json()) as AwardResult;
  assertNotEquals(a2.ladder, null);
  assertEquals(a2.landmarks, ['chichen-itza']);
}, { oneStickerFrom: null });

t('under the one-sticker rule a lucky drop takes the place of the animal, with no shiny', async () => {
  const { ws, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  // Workouts 1 and 2 hand out the milestone and the landmark it queued; workout 3 has nothing else to give.
  for (const minutesAgo of [40, 30]) {
    const { logId } = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo });
    assertEquals((await call(handlerWith(() => 0.5), { logId }, asUser(client.token))).status, 200);
  }
  const w3 = await makeLog(ws, client.id, exerciseId, five(60), { minutesAgo: 10 });
  const a3 = (await (await call(handlerWith(() => 0), { logId: w3.logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(a3.drop, 'pink-river-dolphin');
  assertEquals(a3.ladder, null);
  assert((await stickers(client.id)).every((s) => !s.shiny));
}, { oneStickerFrom: LONG_AGO });

// ---- Sticker set 2 (20261128130000) ---------------------------------------------------------------------------

const bodyweightSets = (n: number) => Array.from({ length: n }, () => ({ w: 0, r: 12 }));

t('as shipped (sticker_set2_min_build null) set 2 is off: a bodyweight workout gets no animal', async () => {
  const { ws, exerciseId } = await makeWorkspace('reps');
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, bodyweightSets(3));
  const award = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(award.ladder, null);
  assertEquals(award.specials, undefined);
});

t('the gate holds until the minimum build reaches sticker_set2_min_build', async () => {
  const { ws, exerciseId } = await makeWorkspace('reps');
  const client = await addClient(ws);
  const { logId } = await makeLog(ws, client.id, exerciseId, bodyweightSets(3));
  const { data } = await admin.from('app_config').select('ios_min_build').single();
  await setOneSticker({ sticker_set2_min_build: (data!.ios_min_build as number) + 1 });
  const award = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(award.ladder, null);
}, { stickerSet2MinBuild: 1 });

t('with set 2 on, a bodyweight workout earns a light animal by its completed sets', async () => {
  const { ws, exerciseId } = await makeWorkspace('reps');
  const client = await addClient(ws);
  // A fixed mid-September morning: no seasonal window and no night session, so no special outranks the animal.
  const { logId } = await makeLog(ws, client.id, exerciseId, bodyweightSets(3), { finishedAt: '2026-09-15T10:00:00.000Z' });
  const award = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;
  assert(award.ladder && ['hummingbird', 'mouse'].includes(award.ladder.key), `got ${award.ladder?.key}`);
  assertEquals(award.ladder.sets, 3);
  assertEquals(award.ladder.multiple, 1);
  assertEquals(award.milestone, 1);
  assert((await stickers(client.id)).some((s) => s.sticker_key === award.ladder!.key));
}, { stickerSet2MinBuild: 1 });

t('with set 2 on, a coach-logged session earns the oxpecker once, in the animal\'s place under the rule', async () => {
  const { ws, coach, exerciseId } = await makeWorkspace();
  const client = await addClient(ws);
  // Mid-September: no seasonal window, so nothing else outranks the first.
  const first = await makeLog(ws, client.id, exerciseId, five(60), { finishedAt: '2026-09-15T10:00:00.000Z' });
  await call(handlerWith(), { logId: first.logId }, asUser(client.token));
  const { logId } = await makeLog(ws, client.id, exerciseId, five(60), { loggedBy: coach.id, finishedAt: '2026-09-16T10:00:00.000Z' });
  const award = (await (await call(handlerWith(), { logId }, asUser(client.token))).json()) as AwardResult;
  assertEquals(award.specials, ['oxpecker-and-rhino']);
  assertEquals(award.ladder, null);
  assert((await stickers(client.id)).some((s) => s.sticker_key === 'oxpecker-and-rhino'));
  // The landmark the first workout queued still waits.
  assertEquals((await queue(client.id)).map((q) => q.kind), ['landmark']);
  // A correction keeps it and adds no animal.
  const again = (await (await call(handlerWith(), { logId, recompute: true }, asUser(coach.token))).json()) as AwardResult;
  assertEquals(again.specials, ['oxpecker-and-rhino']);
  assertEquals(again.ladder, null);
}, { stickerSet2MinBuild: 1, oneStickerFrom: '2020-01-01T00:00:00Z' });

// A free swap, the whole way: the phone's own edits, save_workout_log, the log read back after every save, the award, and
// the rows in personal_records. swappedFrom.done says which sets were ticked before the swap.
type Step = { tick: number; kg: number } | { swapTo: string } | { dropMarks: true };

async function secondExercise(ws: string) {
  const { data, error } = await admin
    .from('exercises')
    .insert({ workspace_id: ws, source: 'custom', name: `Row ${uid()}`, tracking_type: 'weight_reps' })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

/** Logs one exercise of 3 sets step by step as the client, finishes `minutesAgo` before the pinned now, and awards it. */
async function logAndAward(client: Awaited<ReturnType<typeof addClient>>, first: string, steps: Step[], minutesAgo: number) {
  let time = PINNED_NOW - (minutesAgo + steps.length + 1) * MIN;
  const next = () => new Date((time += MIN)).toISOString();
  const pick = (id: string) => ({ id, name: `Exercise ${id.slice(0, 4)}`, trackingType: 'weight_reps' as const });
  const save = async (doc: WorkoutLogDoc): Promise<WorkoutLogDoc> => {
    const saved = await client.client.rpc('save_workout_log', { p_doc: doc });
    if (saved.error) throw saved.error;
    const { data, error } = await client.client.from('workout_logs').select(LOG_TREE_SELECT).eq('id', doc.id).single();
    if (error) throw error;
    return logRowToDoc(data as unknown as LogTreeRow);
  };
  const start = new Date(time).toISOString();
  const makeId = () => crypto.randomUUID();
  let doc = await save(addLogExercise(emptyLog('Swap day', makeId, start), pick(first), makeId, start));
  for (const step of steps) {
    const ex = doc.blocks[0]!.exercises[0]!;
    if ('swapTo' in step) doc = swapLogExercise(doc, ex.id, pick(step.swapTo), next());
    else if ('tick' in step) {
      const id = ex.sets[step.tick]!.id;
      doc = completeSet(updateActual(doc, id, { actualWeightKg: step.kg, actualReps: 5 }), id, next());
    } else {
      const { done: _marks, ...swappedFrom } = ex.swappedFrom!;
      doc = { ...doc, revision: doc.revision + 1, blocks: [{ ...doc.blocks[0]!, exercises: [{ ...ex, swappedFrom }] }] };
    }
    doc = await save(doc);
  }
  doc = await save(finishLog(doc, next()));
  const res = await call(handlerWith(), { logId: doc.id }, asUser(client.token));
  assertEquals(res.status, 200);
  return { logId: doc.id, award: (await res.json()) as AwardResult };
}

/** personal_records of the client: the heaviest set of each exercise, and every exercise and log that has any record. */
async function savedBests(clientId: string) {
  const { data, error } = await admin.from('personal_records').select('exercise_id, kind, value_kg, reps, log_id').eq('client_id', clientId);
  if (error) throw error;
  const heaviest = data.filter((r) => r.kind === 'heaviest').map((r) => [r.exercise_id, Number(r.value_kg), r.log_id]);
  return { heaviest, exercises: [...new Set(data.map((r) => r.exercise_id as string))], maxKg: Math.max(...data.filter((r) => r.kind !== 'e1rm').map((r) => Number(r.value_kg))) };
}

t('a free swap: sets ticked before it are a record for neither exercise, sets after it count for the new one', async () => {
  const { ws, exerciseId: a } = await makeWorkspace();
  const b = await secondExercise(ws);
  const client = await addClient(ws);
  await logAndAward(client, b, [{ tick: 0, kg: 60 }], 60);
  const { logId, award } = await logAndAward(client, a, [{ tick: 0, kg: 100 }, { swapTo: b }, { tick: 1, kg: 70 }, { tick: 2, kg: 65 }], 10);
  assertEquals(award.prs.filter((p) => p.kind === 'heaviest').map((p) => [p.exerciseId, p.valueKg]), [[b, 70]], 'the new record is 70, not 100');
  assertEquals(award.volumeKg, 1175, 'every set still counts in the volume: (100 + 70 + 65) x 5');
  assertEquals(await savedBests(client.id), { heaviest: [[b, 70, logId]], exercises: [b], maxKg: 70 });
});

t('swapped there and back: the first exercise keeps its own sets, and not the one done on the other', async () => {
  const { ws, exerciseId: a } = await makeWorkspace();
  const b = await secondExercise(ws);
  const client = await addClient(ws);
  const { logId, award } = await logAndAward(
    client,
    a,
    [{ tick: 0, kg: 100 }, { swapTo: b }, { tick: 1, kg: 120 }, { swapTo: a }, { tick: 2, kg: 90 }],
    10,
  );
  assertEquals(award.volumeKg, 1550);
  assertEquals(await savedBests(client.id), { heaviest: [[a, 100, logId]], exercises: [a], maxKg: 100 });
});

t('without a swap every set gives its record', async () => {
  const { ws, exerciseId: a } = await makeWorkspace();
  const client = await addClient(ws);
  const { logId, award } = await logAndAward(client, a, [{ tick: 0, kg: 100 }, { tick: 1, kg: 110 }], 10);
  assertEquals(award.volumeKg, 1050);
  assertEquals(await savedBests(client.id), { heaviest: [[a, 110, logId]], exercises: [a], maxKg: 110 });
});

t('a swap saved by an older app build, without marks, counts every set for the new exercise as before', async () => {
  const { ws, exerciseId: a } = await makeWorkspace();
  const b = await secondExercise(ws);
  const client = await addClient(ws);
  const { logId } = await logAndAward(client, a, [{ tick: 0, kg: 100 }, { swapTo: b }, { dropMarks: true }, { tick: 1, kg: 70 }], 10);
  assertEquals(await savedBests(client.id), { heaviest: [[b, 100, logId]], exercises: [b], maxKg: 100 });
});
