// The phone's side of the sticker award (docs/superpowers/specs/2026-11-05-stickers-prs-streaks-design.md):
// asks the award-workout Edge Function what a finished workout earned, keeps the answers it could not show in
// a small per-user queue ("Surprise!" on the next app open), and keeps the profile's time zone current.
// The rules and the words are in awards-logic.ts and @caltracker/shared; the function is the only writer.
import { chunk, createBatcher } from './batch-logic';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import type { AwardResult, LadderAward } from '@caltracker/shared';
import { within } from './active-log-logic';
import {
  askQueuedAward,
  classifyAwardFailure,
  collectQueued,
  createRevealQueue,
  createSharedCalls,
  finishedLogSaved,
  ladderAwardsFrom,
  ladderCacheKey,
  parseLadderCache,
  withLocalPick,
  withServerAwards,
  withoutLocalPick,
  storedOrAskedAward,
  type AwardCall,
  type LadderCache,
  type PendingReveal,
} from './awards-logic';
import { isSignedInAs } from './me';
import { supabase } from './supabase';

/** The reveal waits this long for the server before moving on (the award is queued instead). */
export const AWARD_WAIT_MS = 4000;
/** A finished log that is still uploading is asked again for this long, then left to the queue. */
const UPLOAD_GRACE_MS = 30_000;
const RETRY_EVERY_MS = 800;

type Call = AwardCall;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// One queue per user for the whole app: every reader and writer shares its "one write at a time" line.
const queues = new Map<string, ReturnType<typeof createRevealQueue>>();
function queueFor(userId: string) {
  let q = queues.get(userId);
  if (!q) queues.set(userId, (q = createRevealQueue(AsyncStorage, userId)));
  return q;
}

// Asks for one workout at the same moment (the reveal, the summary, Today, the ask after an upload) are one request.
const sharedAward = createSharedCalls<Call>();
/** One call to award-workout with the signed-in user's JWT; joins a call for the same log already on its way. Never throws. */
const callAward = (logId: string): Promise<Call> => sharedAward(logId, () => sendAward(logId));

async function sendAward(logId: string): Promise<Call> {
  try {
    const res = await supabase.functions.invoke<AwardResult>('award-workout', { body: { logId } });
    // functions-js types the error as any.
    const error: unknown = res.error;
    if (!error && res.data) return { kind: 'ok', result: res.data };
    if (error instanceof FunctionsFetchError) return { kind: 'later' };
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      const body: unknown = await res.json().catch(() => null);
      const hint = typeof body === 'object' && body !== null ? (body as { hint?: unknown }).hint : null;
      return { kind: classifyAwardFailure(res.status, typeof hint === 'string' ? hint : null) };
    }
    return { kind: 'later' };
  } catch {
    return { kind: 'later' };
  }
}

/** Asks until the server has the finished log (it may still be uploading), up to the grace period. */
async function callWithRetry(logId: string): Promise<Call> {
  const stop = Date.now() + UPLOAD_GRACE_MS;
  for (;;) {
    const r = await callAward(logId);
    if (r.kind !== 'retry') return r;
    if (Date.now() + RETRY_EVERY_MS > stop) return { kind: 'later' };
    await sleep(RETRY_EVERY_MS);
  }
}

/**
 * What the finished workout earned, or null when there is nothing to show now: the client was removed
 * ('not_a_client', nothing is queued), or the server did not answer within AWARD_WAIT_MS (the award is queued and
 * shows as "Surprise!" on the next app open, with the answer saved into the queue when it does arrive).
 * `abandoned` tells whether the reveal screen was left before the answer came: then the answer is queued too.
 * Calling again for a log already awarded returns the stored award (the function is idempotent per log).
 */
export async function requestAward(
  logId: string,
  userId: string,
  volumeKg: number,
  abandoned: () => boolean = () => false,
): Promise<AwardResult | null> {
  const queue = queueFor(userId);
  const run = callWithRetry(logId);
  const entry = (result: AwardResult | null): PendingReveal => ({ logId, at: new Date().toISOString(), volumeKg, result });

  const first = await within(run, AWARD_WAIT_MS);
  if (first?.kind === 'ok') {
    // The reveal was left before the answer came: nobody saw it, so it waits for the next app open.
    if (abandoned()) await queue.add(entry(first.result));
    return first.result;
  }
  if (first?.kind === 'none') return null;

  // Too slow, or offline: remember it, and keep what the server says if it says it later.
  if (first === null || first.kind === 'later') await queue.add(entry(null));
  // answer, not add: only while it still waits unanswered. Today may have shown it as "Surprise!" meanwhile and the
  // client put the card away; adding it again would open the same card a second time.
  void run.then(async (late) => {
    if (late.kind === 'ok') await queue.answer(logId, late.result);
    else if (late.kind === 'none') await queue.remove(logId);
  });
  return null;
}

/**
 * Awards waiting to be shown: asks the server for the ones it hasn't answered yet and returns those it has.
 * Entries that are too old are dropped; an entry whose log still hasn't reached the server stays queued.
 */
export function collectPending(userId: string): Promise<PendingReveal[]> {
  return collectQueued({ queue: queueFor(userId), ask: callAward, now: Date.now });
}

/**
 * After every workout save (use-active-log.tsx): when the server now holds the client's finished workout and its
 * award is still waiting in this user's queue unanswered, asks for it now (askQueuedAward) instead of leaving it to
 * Today's next look. Hands the save's answer on unchanged; never waits, never throws.
 */
export function askAwardAfterSave<R extends { applied: boolean; status: string; loggedByOther?: boolean }>(userId: string, logId: string, result: R): R {
  if (finishedLogSaved(result)) void askQueuedAward({ logId, queue: queueFor(userId), ask: callAward, signedIn: () => isSignedInAs(userId), joins: sharedAward.going });
  return result;
}

/** The awards waiting to be shown as "Surprise!" (see collectPending). */
export async function pendingReveals(userId: string): Promise<AwardResult[]> {
  return (await collectPending(userId)).flatMap((e) => (e.result ? [e.result] : []));
}

export const pendingQueue = queueFor;

/** The device's time zone (IANA), or UTC when it can't be read. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Keeps profiles.time_zone equal to the phone's, so the server counts a Sunday-night workout in the client's own
 * week. Only writes when it differs. Best effort: failing (no signal) just means the next sign-in tries again.
 */
export async function syncTimeZone(userId: string): Promise<void> {
  try {
    const zone = deviceTimeZone();
    const { data, error } = await supabase.from('profiles').select('time_zone').eq('id', userId).maybeSingle();
    if (error || !data || data.time_zone === zone) return;
    await supabase.from('profiles').update({ time_zone: zone }).eq('id', userId);
  } catch {
    // retried at the next sign-in
  }
}

/** What this app's workout screens can run. 1 = AMRAP: the server then lets the coach assign one (workout_level). */
const WORKOUT_LEVEL = 1;

/**
 * Tells the server this phone can run an AMRAP (profiles.workout_level, own row). The app may write it but not read it,
 * so a successful write is remembered here. Best effort: after a failure the next sign-in or return to the app tries again.
 */
export async function sendWorkoutLevel(userId: string): Promise<void> {
  try {
    const key = `caltracker.workoutLevel.${userId}`;
    if ((await AsyncStorage.getItem(key)) === String(WORKOUT_LEVEL)) return;
    const { error } = await supabase.from('profiles').update({ workout_level: WORKOUT_LEVEL }).eq('id', userId);
    if (!error) await AsyncStorage.setItem(key, String(WORKOUT_LEVEL));
  } catch {
    // retried at the next sign-in
  }
}

/** How long the reveal waits for the client's ladder history before using the copy on the phone. */
export const LADDER_HISTORY_WAIT_MS = 1500;

async function readLadderCache(key: string): Promise<LadderCache> {
  try {
    return parseLadderCache(await AsyncStorage.getItem(key));
  } catch {
    return parseLadderCache(null);
  }
}

async function writeLadderCache(key: string, cache: LadderCache): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(cache));
  } catch {
    // the copy on the phone is a convenience
  }
}

/**
 * The ladder animal of each of the client's awards with this coach, with its log's finish time, and every awarded log
 * (with or without an animal). Throws offline.
 */
async function fetchLadderAwards(
  userId: string,
  workspaceId: string,
): Promise<{ awards: LadderAward[]; awardedLogIds: string[] }> {
  const { data, error } = await supabase
    .from('awards')
    .select('log_id, ladder_key:result->ladder->>key, workout_logs!inner(finished_at)')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId);
  if (error) throw new Error(`awards: ${error.message}`);
  const awards = data.flatMap((row) => {
    const finishedAt = row.workout_logs?.finished_at;
    return typeof row.ladder_key === 'string' && finishedAt ? [{ logId: row.log_id, finishedAt, key: row.ladder_key }] : [];
  });
  return { awards, awardedLogIds: data.map((row) => row.log_id) };
}

/**
 * The client's ladder awards for the reveal's preview, so it picks the same animal as the server: read from the
 * server (waiting up to LADDER_HISTORY_WAIT_MS) and saved, else the copy on the phone, plus this phone's own
 * previews the server hasn't awarded yet. Never throws.
 */
export async function loadLadderAwards(userId: string, workspaceId: string): Promise<LadderAward[]> {
  const key = ladderCacheKey(userId, workspaceId);
  // A slow answer still refreshes the copy for next time.
  const refreshed = fetchLadderAwards(userId, workspaceId).then(async (server) => {
    const cache = withServerAwards(await readLadderCache(key), server.awards, server.awardedLogIds);
    await writeLadderCache(key, cache);
    return cache;
  });
  const cache = (await within(refreshed, LADDER_HISTORY_WAIT_MS)) ?? (await readLadderCache(key));
  return ladderAwardsFrom(cache, Date.now());
}

/** Remembers the animal shown for a finished log until the server's list includes it. Never throws. */
export async function rememberLadderPick(userId: string, workspaceId: string, pick: LadderAward): Promise<void> {
  const key = ladderCacheKey(userId, workspaceId);
  await writeLadderCache(key, withLocalPick(await readLadderCache(key), pick));
}

/** Forgets the animal previewed for a log whose award came with none (a bonus sticker took its place). Never throws. */
export async function forgetLadderPick(userId: string, workspaceId: string, logId: string): Promise<void> {
  const key = ladderCacheKey(userId, workspaceId);
  await writeLadderCache(key, withoutLocalPick(await readLadderCache(key), logId));
}

/** The award stored for a finished log (the summary's sticker row), or null: not awarded yet, or offline. */
export async function fetchAward(logId: string): Promise<AwardResult | null> {
  try {
    const { data, error } = await supabase.from('awards').select('result').eq('log_id', logId).maybeSingle();
    return error || !data ? null : (data.result as unknown as AwardResult);
  } catch {
    return null;
  }
}

// The Done cards on Today each asked for their own award: asks in the same moment share one read.
const awardBatcher = createBatcher<AwardResult>(async (ids) => {
  const out = new Map<string, AwardResult>();
  for (const part of chunk(ids, 50)) {
    const { data, error } = await supabase.from('awards').select('log_id, result').in('log_id', part);
    if (error) throw new Error(error.message);
    for (const r of data) out.set(r.log_id, r.result as unknown as AwardResult);
  }
  return out;
});

/** Same answer as fetchAward (null on a miss or any failure), but cards asking together make one request. */
export async function fetchAwardBatched(logId: string): Promise<AwardResult | null> {
  try {
    return await awardBatcher.get(logId);
  } catch {
    return null;
  }
}

/**
 * The award of a workout finished on this phone, for its summary: the stored one, else one ask to award-workout (see
 * storedOrAskedAward). Only for the phone's own just-finished workout, the one the reveal asks about anyway: an older
 * workout opened from History is only read (fetchAward), never awarded from here.
 */
export function awardNow(logId: string): Promise<{ award: AwardResult | null; gone: boolean }> {
  return storedOrAskedAward(
    () => fetchAward(logId),
    () => callAward(logId),
  );
}
