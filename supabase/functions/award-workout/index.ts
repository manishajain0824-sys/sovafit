import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  awardContext,
  awardedStickers,
  logRowToDoc,
  planAward,
  safeTimeZone,
  shareSummary,
  type AwardResult,
  type LogTreeRow,
  type QueuedBonus,
  type Rng,
} from '@caltracker/shared';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey, publishableKey } from '../_shared/keys.ts';

// award-workout (docs/superpowers/specs/2026-11-05-stickers-prs-streaks-design.md): the only writer of stickers,
// personal bests and streak stats. Idempotent per log: the first award is stored in `awards` and every later call
// returns it unchanged.
//
// Callers:
//   - the phone, with the client's JWT, after its completed log is saved: { logId }
//   - the catch-up cron job (pg_net), with the x-award-secret header: { logId }
//   - a coach correction (web, Task 7): { logId, recompute: true }. That rewrites the log's PRs, the client's
//     bests and stats from the logs, and never rolls again. A workout keeps its ladder animal forever (only its
//     multiple follows the corrected volume); one with no animal yet may get one. Never a second one per log.
// The dinosaurs and Legends (2026-11-24) are only granted while award_inputs says new_stickers (every phone in use
// has their art); until then the ladder is the 30 animals and no Legend is earned.
// At most one bonus sticker per workout (the shared planAward): the others the workout earned wait in
// award_bonus_queue and are handed out one per later finished workout. One sticker per workout (2026-11-28): a workout
// finished at or after app_config.one_sticker_from gets its ladder animal or a bonus sticker in its place, never both,
// and keeps that on a correction; older workouts (a late catch-up, a coach correction) keep the old rule. Only a first award changes the queue
// (apply_award ignores it on a retry, a recompute or a re-finish), so a workout never hands out or queues twice.
// The award stored includes the workout's volume (volumeKg, from the shared logVolumeKg), so a shared workout card can
// say how much was lifted without the database adding anything up; a recompute refreshes it.
// Sticker set 2 (2026-11-28: light animals, milestone/PR/first/seasonal stickers, landmarks after week 52) is only
// granted while award_inputs says sticker_set2 (app_config.sticker_set2_min_build; null, as it ships, is off).
// A reopened and re-finished log (its revision changed since the award) is recomputed the same way on the next
// plain call. A recompute of a log with no award yet is a full award (the client was always due it).
// A client the coach has removed gets nothing: 403 with hint 'not_a_client', as save_workout_log answers.
// Everything is per workspace: award_inputs hands over only the log's workspace's logs and stickers, so a client
// who joins a new coach starts fresh there.
//
// verify_jwt is off for this function (supabase/config.toml) because the cron job has no user JWT; a user caller's
// token is checked here with auth.getUser instead.

export interface HandlerDeps {
  /** Service-role client. Lives only in this Edge Function, never in app code. */
  supabaseAdmin: SupabaseClient;
  /** The shared secret the catch-up job sends. Empty or missing: secret calls are refused. */
  cronSecret?: string;
  /** Random source in [0, 1) for the rolls. Defaults to the platform CSPRNG; tests inject a fixed one. */
  rng?: Rng;
  /** The current time, for the streak stored in client_stats. Tests may fix it. */
  now?: () => Date;
  /**
   * A client acting as the caller (anon key + their JWT), so the coach check runs under the database's own rules,
   * two-step included (20261121010000_coach_db_enforcement.sql). Defaults to SUPABASE_URL + the publishable (or legacy anon) key.
   */
  asCaller?: (token: string) => SupabaseClient;
}

type Owned = { key: string; count: number; shiny: boolean };
type Inputs = {
  log: {
    id: string;
    client_id: string;
    workspace_id: string;
    status: string;
    revision: number;
    is_client: boolean;
    /** The coach logged it in an in-person session. Missing (a database before 20261128130000): no. */
    coach_logged?: boolean;
  };
  time_zone: string | null;
  award: AwardResult | null;
  award_revision: number | null;
  history_version: string;
  owned: Owned[];
  owned_total: number;
  /** The ladder animal of each of the client's awards in this workspace, with its log's finish time. */
  ladder_awards: Array<{ log_id: string; finished_at: string; key: string }>;
  logs: LogTreeRow[];
  /** The client's bonuses waiting to be given in this workspace, and their fingerprint for apply_award. */
  bonus_queue?: Array<{ id: string; earned_log_id: string; kind: QueuedBonus['kind']; key: string | null; value: number | null; earned_at: string; seq: number }>;
  bonus_queue_version?: string;
  /**
   * Whether the dinosaurs and Legends may be granted (app_config: every phone in use knows them). Missing (a database
   * before 20261124100000) is off: build 13 and older crash on a sticker they have no art for.
   */
  new_stickers?: boolean;
  /**
   * When the one-sticker rule starts (app_config.one_sticker_from): workouts finished at or after it give one sticker.
   * Null (how the migration ships it: the rule off until it is set by hand) or missing (a database before
   * 20261128120000): the old rule.
   */
  one_sticker_from?: string | null;
  /**
   * Whether sticker set 2 may be granted (app_config.sticker_set2_min_build: every phone in use has its art). Missing (a
   * database before 20261128130000) is off.
   */
  sticker_set2?: boolean;
  /** The seasonal stickers already given, with their season year (once per year). */
  season_awards?: Array<{ key: string; year: number }>;
};
type Applied = { status: 'existing' | 'awarded' | 'recomputed'; result: AwardResult } | { status: 'conflict' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ATTEMPTS = 3;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (error: string, status: number) => json({ error }, status);
const NOT_A_CLIENT = 'not_a_client';
const notAClient = () => json({ error: 'You are no longer a client of this coach.', hint: NOT_A_CLIENT }, 403);
const serverError = () => fail('Something went wrong. Please try again.', 500);

function logFailure(step: string, err: unknown) {
  console.error(`award-workout: ${step} failed`, err instanceof Error ? err.message : JSON.stringify(err));
}

/** A uniform [0, 1) from 32 random bits of the platform CSPRNG. */
export const cryptoRng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

/** Compares in time independent of where the strings differ. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i % x.length] ?? 0) ^ (y[i % y.length] ?? 0);
  return diff === 0;
}

export function createHandler({ supabaseAdmin: admin, cronSecret, rng = cryptoRng, now = () => new Date(), asCaller = defaultAsCaller }: HandlerDeps) {
  /** The caller: 'cron' for the secret, a user id for a valid JWT, or null. */
  async function caller(req: Request): Promise<'cron' | { userId: string; token: string } | null> {
    const secret = req.headers.get('x-award-secret');
    if (secret !== null) return cronSecret && sameSecret(secret, cronSecret) ? 'cron' : null;
    const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return null;
    const { data, error } = await admin.auth.getUser(token);
    return error || !data.user ? null : { userId: data.user.id, token };
  }

  // Asked with the caller's own token (not the service role), like send-invite: a coach's password-only session, which
  // the database refuses coach access, can't trigger a recompute either.
  async function isCoachOf(token: string, workspaceId: string): Promise<boolean> {
    const { data, error } = await asCaller(token).rpc('is_coach_of', { ws: workspaceId });
    if (error) logFailure('coach check', error);
    return data === true;
  }

  async function handle(req: Request): Promise<Response> {
    if (req.method !== 'POST') return fail('Method not allowed', 405);

    const who = await caller(req);
    if (!who) return fail('Sign in to collect awards.', 401);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail('Send { logId }.', 400);
    }
    const { logId, recompute } = (body ?? {}) as { logId?: unknown; recompute?: unknown };
    if (typeof logId !== 'string' || !UUID.test(logId) || (recompute !== undefined && typeof recompute !== 'boolean')) {
      return fail('Send { logId }.', 400);
    }

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const { data, error } = await admin.rpc('award_inputs', { p_log_id: logId });
      if (error) {
        logFailure('load', error);
        return serverError();
      }
      const inputs = data as Inputs | null;
      if (!inputs) return fail('Workout not found.', 404);

      // A recompute is for the cron job or a coach after a correction. The client's own call never forces one: a
      // reopened and re-finished log is recomputed anyway (its revision changed), so the flag only cost a full rewrite.
      let force = who === 'cron' && recompute === true;
      if (who !== 'cron' && inputs.log.client_id !== who.userId) {
        // Only the client earns from their own workout; their coach may ask for a recompute after a correction.
        if (!(recompute === true && (await isCoachOf(who.token, inputs.log.workspace_id)))) {
          return fail('This workout belongs to someone else.', 403);
        }
        force = true;
      }
      if (!inputs.log.is_client) return notAClient();
      if (inputs.log.status !== 'completed') return fail('Finish the workout first.', 409);
      // Already awarded for this version of the log: the same answer every time.
      if (inputs.award && !force && inputs.award_revision === inputs.log.revision) {
        return json(inputs.award);
      }

      const ladderAwards = (inputs.ladder_awards ?? []).map((a) => ({ logId: a.log_id, finishedAt: a.finished_at, key: a.key }));
      const docs = inputs.logs.map(logRowToDoc);
      const ctx = awardContext(
        docs,
        logId,
        safeTimeZone(inputs.time_zone),
        now().toISOString(),
        ladderAwards,
      );
      const owned = new Map(inputs.owned.map((o) => [o.key, { count: o.count, shiny: o.shiny }]));
      // An award already stored keeps its animal forever; apply_award and the awards trigger hold that too.
      const keepLadder = inputs.award ? (inputs.award.ladder?.key ?? null) : null;
      const bonusQueue: QueuedBonus[] = (inputs.bonus_queue ?? []).map((q) => ({
        id: q.id,
        earnedLogId: q.earned_log_id,
        kind: q.kind,
        key: q.key,
        value: q.value,
        earnedAt: q.earned_at,
        seq: q.seq,
      }));
      const plan = planAward({
        ...ctx,
        owned,
        rng,
        keepLadder,
        bonusQueue,
        newStickers: inputs.new_stickers === true,
        oneStickerFrom: inputs.one_sticker_from ?? null,
        stored: inputs.award,
        stickerSet2: inputs.sticker_set2 === true,
        coachLogged: inputs.log.coach_logged === true,
        seasonsEarned: inputs.season_awards ?? [],
      });
      // The Workout Summary the client sees, stored with the award so a shared workout card can look like it. The award
      // never fails for it.
      let award = plan.award;
      try {
        const shared = shareSummary(ctx.log, docs);
        award = { ...award, summary: shared.summary, summaryExercises: shared.exercises };
      } catch (err) {
        logFailure('share summary', err);
      }

      const { data: applied, error: applyError } = await admin.rpc('apply_award', {
        p_log_id: logId,
        p_result: {
          mode: force ? 'recompute' : 'award',
          history_version: inputs.history_version,
          owned_total: inputs.owned_total,
          award,
          stickers: awardedStickers(award),
          bonus: {
            queue_version: inputs.bonus_queue_version ?? '',
            from_queue: plan.fromQueue,
            discard: plan.discard,
            enqueue: plan.enqueue,
          },
          records: ctx.records.map((r) => ({
            exercise_id: r.exerciseId,
            kind: r.kind,
            value_kg: r.valueKg,
            reps: r.reps,
            log_id: r.logId,
            achieved_at: r.achievedAt,
          })),
          stats: {
            workouts: ctx.current.workouts,
            streak: ctx.current.streak,
            streak_week: ctx.currentStreakWeek,
            best_streak: ctx.current.bestStreak,
            journey_week: ctx.current.streak,
            pr_count: ctx.current.prCount,
            lifetime_volume_kg: ctx.current.lifetimeVolumeKg,
          },
        },
      });
      if (applyError) {
        // The log was reopened or deleted between the load and the write.
        if (applyError.code === '23514') return fail('Finish the workout first.', 409);
        if (applyError.code === 'P0002') return fail('Workout not found.', 404);
        if (applyError.code === '42501') return notAClient();
        logFailure('apply', applyError);
        return serverError();
      }
      const outcome = applied as Applied;
      if (outcome.status !== 'conflict') return json(outcome.result);
      // The client's logs or stickers changed meanwhile (a save, a correction, another workout's award): read
      // them again and work the award out again.
    }
    logFailure('apply', new Error(`history kept changing after ${MAX_ATTEMPTS} attempts for ${logId}`));
    return fail('Something went wrong. Please try again.', 503);
  }

  return async (req: Request): Promise<Response> => {
    try {
      return await handle(req);
    } catch (err) {
      logFailure('award', err);
      return serverError();
    }
  };
}

function defaultAsCaller(token: string): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

if (import.meta.main) {
  const env = Deno.env;
  Deno.serve(
    withErrorReporting(
      'fn:award-workout',
      createHandler({
        supabaseAdmin: createClient(env.get('SUPABASE_URL')!, secretKey(env), {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
        cronSecret: env.get('AWARD_WORKOUT_SECRET') ?? '',
      }),
    ),
  );
}
