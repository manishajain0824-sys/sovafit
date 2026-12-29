/*
 * AMRAP ("as many rounds as possible") rules: the clock, round taps, reps per round, the end editor, the key that says
 * which AMRAPs are "the same", and last time / best. Pure: times are ms since 1970 (`now`) or running ms; every change
 * takes the log and returns a new log, or the SAME object when it is refused or changes nothing.
 *
 * An AMRAP is an ordinary `superset` (or `straight`) block with `amrap` set; each exercise has one set whose
 * `actualReps` is the real total (the sum of the reps of every finished round), so builds that don't know AMRAP still
 * read the right totals. See docs: the AMRAP plan, sections 1, 5 and 6.
 */
import { AMRAP_MAX_ROUND_REPS, amrapTargetReps, type AmrapPlan, type WorkoutBlockDoc } from '../workouts/schema';
import { AMRAP_MAX_ROUNDS, type AmrapLap, type AmrapLog, type AmrapState, type LogBlockDoc, type LogStatus, type WorkoutLogDoc } from './schema';

/** A tap counts only after this much running time since the last round, start or resume; a round shows green as long. */
export const AMRAP_GUARD_MS = 2000;
/** Automatic totals stop here (the set's actual reps allow 0 to 1000). */
export const AMRAP_MAX_TOTAL = 1000;

export type AmrapPhase = 'before' | 'running' | 'paused' | 'ended';
export type AmrapClock = {
  phase: AmrapPhase;
  passedMs: number;
  leftMs: number;
  /** When the time runs out (ms since 1970), while running; else null. */
  endsAt: number | null;
  /** A round was just tapped: running, the last lap is later than the last start or resume, and under 2 s old. */
  green: boolean;
  /** The round being done (rounds done + 1); null once ended. */
  roundInProgress: number | null;
};

/** The end editor's draft (Edit reps at the end, or in-person logging). Lives on the screen until Done (applyAmrapEnd). */
export type AmrapEndDraft = {
  rounds: number;
  /** The rounds with their times and reps; null with no clock (in person). */
  laps: AmrapLap[] | null;
  /** Each exercise's total, in the block's order. */
  totals: number[];
  /** Rounds taken off since the sheet opened, last taken off last: + brings them back first. */
  removed: AmrapLap[];
};

export type AmrapScore = { key: string; logId: string; at: string; rounds: number };
export type AmrapCompare = { last: AmrapScore | null; best: AmrapScore | null; isBest: boolean };

type AnyBlock = Pick<WorkoutBlockDoc, 'kind'> & { amrap?: AmrapPlan | null | undefined };
type AmrapLogBlock = LogBlockDoc & { amrap: AmrapLog };

export function isAmrap(block: AnyBlock): boolean {
  return block.amrap !== null && block.amrap !== undefined && block.kind !== 'choice';
}

const isLogAmrap = (b: LogBlockDoc): b is AmrapLogBlock => isAmrap(b);

/** An AMRAP counts as 1 set everywhere (plan section 3): done once any round is in (sets are ticked from round 1). */
export function amrapSetDone(block: LogBlockDoc): boolean {
  return block.exercises.some((e) => e.sets.some((s) => s.completedAt !== null));
}

/**
 * The AMRAP page is finished: its clock has ended, or it was scored without a clock (in person). A clock past its time
 * but not yet ended still counts as open: the screen ends it (endAmrap) the moment the time is up.
 */
export function amrapDone(block: LogBlockDoc): boolean {
  const amrap = block.amrap;
  if (!amrap) return false;
  const st = amrap.state;
  if (st && st.startedAt !== null) return st.endedAt !== null;
  return amrap.rounds !== null;
}

/** The coach's reps per round, in the block's exercise order (0 where the plan has none: the schema refuses that). */
function targetsOf(block: LogBlockDoc): number[] {
  return block.exercises.map((e) => {
    const t = e.sets[0]?.target;
    return (t ? (t.repsMin ?? t.repsMax) : null) ?? 0;
  });
}

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Reps for the round in progress, in order: the client's (`roundReps`), else the coach's. */
export function amrapRoundReps(block: LogBlockDoc): number[] {
  return block.amrap?.state?.roundReps ?? targetsOf(block);
}

/**
 * Own reps (plan section 6): any finished round has reps other than the coach's. Until the end, and at 0 rounds, the
 * reps set for the next round count too (so "Your reps today" shows right after Done). `ended` lets a finished log
 * count as ended even if its clock was never stopped.
 */
function ownReps(block: AmrapLogBlock, ended: boolean): boolean {
  const st = block.amrap.state;
  if (!st) return false;
  const targets = targetsOf(block);
  if (st.laps.some((lap) => !sameList(lap.reps, targets))) return true;
  const roundRepsCount = !ended || st.laps.length === 0;
  return roundRepsCount && st.roundReps !== null && !sameList(st.roundReps, targets);
}

export function hasOwnReps(block: LogBlockDoc): boolean {
  return isLogAmrap(block) && ownReps(block, block.amrap.state?.endedAt !== null && block.amrap.state?.endedAt !== undefined);
}

/** The Edit sheet's "not compared" note: a finished round, or the numbers in the sheet, differ from the coach's. */
export function hasOwnRepsWith(block: LogBlockDoc, draft: readonly number[]): boolean {
  if (!isLogAmrap(block)) return false;
  const targets = targetsOf(block);
  return !sameList(draft, targets) || (block.amrap.state?.laps.some((lap) => !sameList(lap.reps, targets)) ?? false);
}

const lastMeasured = (st: AmrapState): number => {
  for (let i = st.laps.length - 1; i >= 0; i -= 1) {
    const ms = st.laps[i]!.ms;
    if (ms !== null) return ms;
  }
  return 0;
};

/** Running time now, kept between the last lap (or the last start / resume) and the full time; `raw` is unclamped. */
function passedOf(st: AmrapState, fullMs: number, now: number): { passed: number; raw: number } {
  if (st.runAt === null) return { passed: Math.min(st.bankedMs, fullMs), raw: st.bankedMs };
  const raw = st.bankedMs + (now - st.runAt);
  const floor = Math.max(st.bankedMs, lastMeasured(st));
  return { passed: Math.min(fullMs, Math.max(floor, raw)), raw: Math.max(floor, raw) };
}

export function amrapClock(block: LogBlockDoc, status: LogStatus, now: number): AmrapClock {
  const amrap = block.amrap;
  const fullMs = (amrap?.seconds ?? 0) * 1000;
  const st = amrap?.state ?? null;
  const rounds = st?.laps.length ?? 0;
  const at = (phase: AmrapPhase, passedMs: number, extra: Partial<AmrapClock> = {}): AmrapClock => ({
    phase,
    passedMs,
    leftMs: fullMs - passedMs,
    endsAt: null,
    green: false,
    roundInProgress: phase === 'ended' ? null : rounds + 1,
    ...extra,
  });
  if (!st || st.startedAt === null) return status === 'in_progress' && amrap?.rounds == null ? at('before', 0) : at('ended', 0);
  if (st.endedAt !== null) return at('ended', Math.min(st.bankedMs, fullMs));
  if (status !== 'in_progress') {
    // Finished while the clock ran (the server's idle job never stops it): what was measured, never running again.
    return at('ended', st.runAt === null ? Math.min(st.bankedMs, fullMs) : Math.min(fullMs, Math.max(st.bankedMs, lastMeasured(st))));
  }
  const { passed, raw } = passedOf(st, fullMs, now);
  if (raw >= fullMs) return at('ended', fullMs);
  if (st.runAt === null) return at('paused', passed);
  const last = st.laps.at(-1)?.ms ?? null;
  const green = last !== null && last > st.bankedMs && passed - last < AMRAP_GUARD_MS;
  return at('running', passed, { endsAt: now + (fullMs - passed), green });
}

/** Replaces the AMRAP block `blockId` by `fn`'s result; refused (same log) when it is no AMRAP, the log is not in progress, or `fn` returns the block. */
function mapAmrap(log: WorkoutLogDoc, blockId: string, now: number, fn: (b: AmrapLogBlock, nowIso: string) => LogBlockDoc, activity = true): WorkoutLogDoc {
  if (log.status !== 'in_progress') return log;
  const block = log.blocks.find((b) => b.id === blockId);
  if (!block || !isLogAmrap(block)) return log;
  const nowIso = new Date(now).toISOString();
  const next = fn(block, nowIso);
  if (next === block) return log;
  return {
    ...log,
    blocks: log.blocks.map((b) => (b.id === blockId ? next : b)),
    ...(activity ? { lastActivityAt: nowIso } : {}),
    revision: log.revision + 1,
  };
}

const withState = (b: AmrapLogBlock, state: AmrapState | null, rounds = b.amrap.rounds): AmrapLogBlock => ({ ...b, amrap: { ...b.amrap, state, rounds } });

/**
 * The block's sets with these totals: ticked while there are rounds or reps (0 rounds and 0 reps clears the ticks). A
 * tapped round (`tap`) moves every tick to now, so the tick time is the latest round (auto-finish and the server's
 * latest completed_at read it); a correction keeps the tick time it had.
 */
function withTotals(b: AmrapLogBlock, rounds: number, totals: readonly number[], nowIso: string, tap = false): AmrapLogBlock['exercises'] {
  return b.exercises.map((e, i) => {
    const total = Math.min(AMRAP_MAX_TOTAL, totals[i] ?? 0);
    const done = rounds > 0 || total > 0;
    return {
      ...e,
      sets: e.sets.map((s, si) =>
        si === 0
          ? { ...s, actualReps: done ? total : null, completedAt: done ? (tap ? nowIso : (s.completedAt ?? nowIso)) : null }
          : s,
      ),
    };
  });
}

/** Each exercise's total from the rounds (never counted up: always summed again). */
const sumLaps = (laps: readonly AmrapLap[], n: number): number[] =>
  Array.from({ length: n }, (_, i) => Math.min(AMRAP_MAX_TOTAL, laps.reduce((s, lap) => s + (lap.reps[i] ?? 0), 0)));

/** The clock is started and not yet stopped, the log in progress, and the time not run out. */
function live(b: AmrapLogBlock, now: number): AmrapState | null {
  const st = b.amrap.state;
  if (!st || st.startedAt === null || st.endedAt !== null) return null;
  return passedOf(st, b.amrap.seconds * 1000, now).raw >= b.amrap.seconds * 1000 ? null : st;
}

export function startAmrap(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b) => {
    const st = b.amrap.state;
    if (b.amrap.rounds !== null || (st && st.startedAt !== null)) return b;
    return withState(b, { startedAt: now, runAt: now, bankedMs: 0, laps: [], roundReps: st?.roundReps ?? null, endedAt: null, savedAt: null }, 0);
  });
}

export function pauseAmrap(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b) => {
    const st = live(b, now);
    if (!st || st.runAt === null) return b;
    return withState(b, { ...st, runAt: null, bankedMs: passedOf(st, b.amrap.seconds * 1000, now).passed });
  });
}

/** Resume, also the start after the countdown or Skip. A running clock gives the same object, so it never starts twice. */
export function resumeAmrap(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b) => {
    const st = live(b, now);
    if (!st || st.runAt !== null) return b;
    return withState(b, { ...st, runAt: now });
  });
}

/** The clock stopped for good: at `now`, or at the moment the time ran out when that is earlier. */
function stoppedState(st: AmrapState, fullMs: number, now: number): AmrapState {
  if (st.runAt === null) return { ...st, endedAt: now };
  const { passed, raw } = passedOf(st, fullMs, now);
  if (raw >= fullMs) return { ...st, runAt: null, bankedMs: fullMs, endedAt: st.runAt + (fullMs - st.bankedMs) };
  return { ...st, runAt: null, bankedMs: passed, endedAt: now };
}

/** End now, or at time up (fixes `endedAt` at the real end). Refused before the start and once ended. */
export function endAmrap(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b) => {
    const st = b.amrap.state;
    if (!st || st.startedAt === null || st.endedAt !== null) return b;
    return withState(b, stoppedState(st, b.amrap.seconds * 1000, now));
  });
}

/**
 * Stops every AMRAP clock still going, as of `atMs` (finishing a log, or reopening one the server finished): a finished
 * or auto-finished log never runs again. Same log when none was going. Used by ops.ts (finishLog, reopenLog).
 */
export function stopAmrapClocks(log: WorkoutLogDoc, atMs: number): WorkoutLogDoc {
  let changed = false;
  const blocks = log.blocks.map((b) => {
    if (!isLogAmrap(b)) return b;
    const st = b.amrap.state;
    if (!st || st.startedAt === null || st.endedAt !== null) return b;
    changed = true;
    return withState(b, stoppedState(st, b.amrap.seconds * 1000, atMs));
  });
  return changed ? { ...log, blocks } : log;
}

/** A round done: a lap with the time and the reps set now; rounds and totals follow. Refused by the 2-second guard, paused, at full time and at 500. */
export function tapRound(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b, nowIso) => {
    const st = live(b, now);
    if (!st || st.runAt === null || st.laps.length >= AMRAP_MAX_ROUNDS) return b;
    const { passed } = passedOf(st, b.amrap.seconds * 1000, now);
    if (passed - Math.max(lastMeasured(st), st.bankedMs) < AMRAP_GUARD_MS) return b;
    const reps = amrapRoundReps(b);
    if (reps.length !== b.exercises.length || reps.some((r) => r < 1 || r > AMRAP_MAX_ROUND_REPS)) return b;
    const laps = [...st.laps, { ms: passed, reps: [...reps] }];
    const next = withState(b, { ...st, laps }, laps.length);
    return { ...next, exercises: withTotals(next, laps.length, sumLaps(laps, b.exercises.length), nowIso, true) };
  });
}

/**
 * The phone's clock was changed: `passedMs` is the true running time (kept between the last lap and the full time). Not
 * activity. Needs only a started, running clock that has not ended: a jump forward past the full time reads as time
 * up, so this is called BEFORE any time-up end (review 28 Dec), and brings the clock back.
 */
export function fixAmrapClock(log: WorkoutLogDoc, blockId: string, passedMs: number, now: number): WorkoutLogDoc {
  return mapAmrap(
    log,
    blockId,
    now,
    (b) => {
      const st = b.amrap.state;
      if (!st || st.startedAt === null || st.endedAt !== null || st.runAt === null || !Number.isFinite(passedMs)) return b;
      const fullMs = b.amrap.seconds * 1000;
      const p = Math.min(fullMs, Math.max(st.bankedMs, lastMeasured(st), Math.round(passedMs)));
      const runAt = now - (p - st.bankedMs);
      return runAt === st.runAt ? b : withState(b, { ...st, runAt });
    },
    false,
  );
}

/** The phone's clock and the monotonic clock may drift this far apart before the AMRAP clock is fixed (section 5). */
export const AMRAP_CLOCK_SKEW_MS = 2000;

/** A pair of readings taken together: the phone's clock (`Date.now()`) and a monotonic one (`performance.now()`). */
export type ClockBaseline = { wall: number; mono: number };

/**
 * How far the phone's clock moved beyond the time that really passed since `base` (the monotonic clock): positive when
 * it was put forward, negative when back. Only meaningful while the app stayed in the foreground since `base`: on
 * every resume a new baseline is taken, and nothing is fixed from the gap (review 28 Dec).
 */
export function amrapClockSkew(base: ClockBaseline, wall: number, mono: number): number {
  return wall - base.wall - (mono - base.mono);
}

/**
 * The phone's once-a-second AMRAP check. First the clock-change fix: with the phone's clock `skewMs` off the true time
 * (amrapClockSkew; more than AMRAP_CLOCK_SKEW_MS), each running clock gets back the time that really passed
 * (fixAmrapClock, BEFORE any time-up end, review 28 Dec). Then an AMRAP whose time really ran out is ended at its real
 * end (endAtTimeUp: not activity). Same log when nothing changed; refused for a log not in progress.
 */
export function checkAmrapClocks(log: WorkoutLogDoc, now: number, skewMs: number): WorkoutLogDoc {
  if (log.status !== 'in_progress') return log;
  let next = log;
  if (Math.abs(skewMs) > AMRAP_CLOCK_SKEW_MS) {
    for (const b of log.blocks) {
      const st = isLogAmrap(b) ? b.amrap.state : null;
      if (!st || st.startedAt === null || st.endedAt !== null || st.runAt === null) continue;
      // The running time as the true clock gives it (unclamped: fixAmrapClock keeps it between the last lap and full).
      next = fixAmrapClock(next, b.id, st.bankedMs + (now - skewMs - st.runAt), now);
    }
  }
  for (const b of next.blocks) {
    if (!isLogAmrap(b)) continue;
    const st = b.amrap.state;
    if (!st || st.startedAt === null || st.endedAt !== null) continue;
    const fullMs = b.amrap.seconds * 1000;
    if (passedOf(st, fullMs, now).raw >= fullMs) next = endAtTimeUp(next, b.id, now);
  }
  return next;
}

/**
 * Time up found by the check (not a tap): not activity, so a forgotten AMRAP opened hours later still finishes on
 * open; lastActivityAt becomes the later of what it was and the real end (fix round 1, 28 Dec).
 */
function endAtTimeUp(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  const next = mapAmrap(
    log,
    blockId,
    now,
    (b) => {
      const st = b.amrap.state;
      if (!st || st.startedAt === null || st.endedAt !== null) return b;
      return withState(b, stoppedState(st, b.amrap.seconds * 1000, now));
    },
    false,
  );
  const block = next.blocks.find((b) => b.id === blockId);
  const endedAt = block && isLogAmrap(block) ? (block.amrap.state?.endedAt ?? null) : null;
  if (next === log || endedAt === null || endedAt <= Date.parse(next.lastActivityAt)) return next;
  return { ...next, lastActivityAt: new Date(endedAt).toISOString() };
}

/** When the end notification should ring: the earliest end of a running AMRAP in a log in progress, or null (none to set). */
export function amrapAlarmAt(log: WorkoutLogDoc, now: number): number | null {
  if (log.status !== 'in_progress') return null;
  let at: number | null = null;
  for (const b of log.blocks) {
    if (!isLogAmrap(b)) continue;
    const c = amrapClock(b, log.status, now);
    if (c.phase === 'running' && c.endsAt !== null && (at === null || c.endsAt < at)) at = c.endsAt;
  }
  return at;
}

/**
 * Reps for the round in progress and later ones (Edit reps before or during): one per exercise, 1 to 100. Never
 * touches laps, totals or the clock. All equal to the plan = null (and before the start no clock state at all).
 * Refused once ended (also when the time has run out).
 */
export function setRoundReps(log: WorkoutLogDoc, blockId: string, reps: readonly number[], now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b) => {
    if (reps.length !== b.exercises.length || reps.some((r) => !Number.isInteger(r) || r < 1 || r > AMRAP_MAX_ROUND_REPS)) return b;
    const st = b.amrap.state;
    const started = st !== null && st.startedAt !== null;
    if (started ? !live(b, now) : b.amrap.rounds !== null) return b;
    if (sameList(amrapRoundReps(b), reps)) return b;
    const roundReps = sameList(reps, targetsOf(b)) ? null : [...reps];
    if (!started && roundReps === null) return withState(b, null);
    const base: AmrapState = st ?? { startedAt: null, runAt: null, bankedMs: 0, laps: [], roundReps: null, endedAt: null, savedAt: null };
    return withState(b, { ...base, roundReps });
  });
}

/** The end editor's starting draft: when ended, or with no clock (in person). Else null. */
export function amrapEndDraft(block: LogBlockDoc): AmrapEndDraft | null {
  if (!isLogAmrap(block)) return null;
  const st = block.amrap.state;
  const clock = st !== null && st.startedAt !== null;
  if (clock && st.endedAt === null) return null;
  const totals = block.exercises.map((e) => e.sets[0]?.actualReps ?? 0);
  return clock ? { rounds: st.laps.length, laps: [...st.laps], totals, removed: [] } : { rounds: block.amrap.rounds ?? 0, laps: null, totals, removed: [] };
}

/**
 * Rounds - / + in the end editor. - takes off the last round with its time and reps; + first brings back rounds taken
 * off in this sheet (with their times), then adds a round with the reps set last and no time. Every tap sums all
 * totals again (replacing totals corrected by hand); in person (no laps) totals = rounds x the reps in force
 * (amrapRoundReps: the client's or coach's reps set before the start, else the plan's). 0 to 500.
 */
export function draftRounds(block: LogBlockDoc, draft: AmrapEndDraft, step: 1 | -1): AmrapEndDraft {
  const rounds = draft.rounds + step;
  if (rounds < 0 || rounds > AMRAP_MAX_ROUNDS) return draft;
  const n = block.exercises.length;
  if (draft.laps === null) {
    const reps = amrapRoundReps(block);
    return { ...draft, rounds, totals: reps.map((t) => Math.min(AMRAP_MAX_TOTAL, rounds * t)).slice(0, n) };
  }
  let laps: AmrapLap[];
  let removed: AmrapLap[];
  if (step === -1) {
    laps = draft.laps.slice(0, -1);
    removed = [...draft.removed, draft.laps.at(-1)!];
  } else if (draft.removed.length > 0) {
    laps = [...draft.laps, draft.removed.at(-1)!];
    removed = draft.removed.slice(0, -1);
  } else {
    laps = [...draft.laps, { ms: null, reps: [...amrapRoundReps(block)] }];
    removed = draft.removed;
  }
  return { rounds, laps, totals: sumLaps(laps, n), removed };
}

/** - / + on one exercise's total: changes only that total (0 to 1000), no round, score or key. */
export function draftTotal(draft: AmrapEndDraft, index: number, reps: number): AmrapEndDraft {
  if (!Number.isInteger(reps) || reps < 0 || reps > AMRAP_MAX_TOTAL || index < 0 || index >= draft.totals.length) return draft;
  if (draft.totals[index] === reps) return draft;
  return { ...draft, totals: draft.totals.map((t, i) => (i === index ? reps : t)) };
}

/**
 * Done in the end editor: the draft's rounds, laps and totals go into the log. Refused while the clock runs or for a
 * draft that doesn't fit. Without a clock, 0 rounds and 0 reps is "not started" again (rounds null), so Start works.
 */
export function applyAmrapEnd(log: WorkoutLogDoc, blockId: string, draft: AmrapEndDraft, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b, nowIso) => {
    const current = amrapEndDraft(b);
    if (!current) return b;
    if ((current.laps === null) !== (draft.laps === null)) return b;
    if (draft.totals.length !== b.exercises.length || draft.rounds < 0 || draft.rounds > AMRAP_MAX_ROUNDS) return b;
    if (draft.laps !== null && draft.laps.length !== draft.rounds) return b;
    const notStarted = draft.laps === null && draft.rounds === 0 && draft.totals.every((t) => t === 0);
    const rounds = notStarted ? null : draft.rounds;
    const sameLaps = JSON.stringify(current.laps) === JSON.stringify(draft.laps);
    if (sameLaps && current.rounds === draft.rounds && sameList(current.totals, draft.totals) && b.amrap.rounds === rounds) return b;
    const st = b.amrap.state;
    const next = draft.laps !== null && st ? withState(b, { ...st, laps: draft.laps.map((l) => ({ ms: l.ms, reps: [...l.reps] })) }, draft.rounds) : withState(b, st, rounds);
    return { ...next, exercises: withTotals(next, draft.rounds, draft.totals, nowIso) };
  });
}

/** Save score is on: any exercise has reps above 0. */
export function canSaveAmrap(block: LogBlockDoc): boolean {
  return block.exercises.some((e) => e.sets.some((s) => (s.actualReps ?? 0) > 0));
}

/** Save score: `savedAt`, once, after the clock ended. */
export function saveAmrap(log: WorkoutLogDoc, blockId: string, now: number): WorkoutLogDoc {
  return mapAmrap(log, blockId, now, (b) => {
    const st = b.amrap.state;
    if (!st || st.endedAt === null || st.savedAt !== null || !canSaveAmrap(b)) return b;
    return withState(b, { ...st, savedAt: now });
  });
}

/**
 * One row per round, oldest first: whole seconds of running time (they add up to the last measured lap), or null for
 * a round added by hand. In person (no clock) every round is null.
 */
export function amrapRoundTimes(block: LogBlockDoc): Array<{ round: number; seconds: number | null }> {
  if (!isLogAmrap(block)) return [];
  const st = block.amrap.state;
  if (!st || st.startedAt === null) return Array.from({ length: block.amrap.rounds ?? 0 }, (_, i) => ({ round: i + 1, seconds: null }));
  let prev = 0;
  return st.laps.map((lap, i) => {
    if (lap.ms === null) return { round: i + 1, seconds: null };
    const seconds = Math.floor(lap.ms / 1000) - prev;
    prev = Math.floor(lap.ms / 1000);
    return { round: i + 1, seconds };
  });
}

/** Same AMRAP = same time, exercises in the same order and reps per round (not the name). */
function keyFrom(seconds: number, parts: Array<{ exerciseId: string; reps: number | null }>): string {
  return `amrap:${seconds}:${parts.map((p) => `${p.exerciseId}x${p.reps ?? ''}`).join(',')}`;
}

/** The AMRAP's key, for a plan or log block (from its own snapshot); null for a normal block or with own reps. */
export function amrapKey(block: WorkoutBlockDoc | LogBlockDoc): string | null {
  if (!isAmrap(block) || !block.amrap) return null;
  if ('pickedExerciseId' in block) return logKey(block, block.amrap.state?.endedAt != null);
  const plan = block;
  return keyFrom(
    block.amrap.seconds,
    plan.exercises.map((e) => ({ exerciseId: e.exerciseId, reps: amrapTargetReps(e.sets[0]) })),
  );
}

/** A log block's key; `ended` for a finished log (see hasOwnReps). */
export function logKey(block: LogBlockDoc, ended: boolean): string | null {
  if (!isLogAmrap(block) || ownReps(block, ended)) return null;
  const targets = block.exercises.map((e) => e.sets[0]?.target ?? null);
  return keyFrom(
    block.amrap.seconds,
    block.exercises.map((e, i) => ({ exerciseId: e.exerciseId, reps: targets[i] ? (targets[i].repsMin ?? targets[i].repsMax) : null })),
  );
}

/** The scores a finished log adds: one per scored AMRAP with a key (own reps never; nothing counted, no score). */
export function amrapScoresOf(log: WorkoutLogDoc): AmrapScore[] {
  if (log.status !== 'completed') return [];
  const at = log.finishedAt ?? log.startedAt;
  return log.blocks.flatMap((b) => {
    if (!isLogAmrap(b) || b.amrap.rounds === null || !amrapSetDone(b)) return [];
    const key = logKey(b, true);
    return key === null ? [] : [{ key, logId: log.id, at, rounds: b.amrap.rounds }];
  });
}

/**
 * Last time and best for `key` from EARLIER logs only (not `logId`, not at or after `at`). Best = most rounds, a tie
 * to the earlier date. `isBest`: `rounds` beats an earlier best (never on a first time).
 */
export function compareAmrap(key: string | null, scores: readonly AmrapScore[], logId: string, at: string, rounds: number | null): AmrapCompare {
  if (key === null) return { last: null, best: null, isBest: false };
  const atMs = Date.parse(at);
  const earlier = scores.filter((s) => s.key === key && s.logId !== logId && Date.parse(s.at) < atMs);
  let last: AmrapScore | null = null;
  let best: AmrapScore | null = null;
  for (const s of earlier) {
    if (!last || Date.parse(s.at) > Date.parse(last.at)) last = s;
    if (!best || s.rounds > best.rounds || (s.rounds === best.rounds && Date.parse(s.at) < Date.parse(best.at))) best = s;
  }
  return { last, best, isBest: rounds !== null && best !== null && rounds > best.rounds };
}

/** "AMRAP · 20 min" ("AMRAP · 1 min 30 s" off the minute). */
export function amrapLabel(block: { amrap?: { seconds: number } | null | undefined }): string {
  const seconds = block.amrap?.seconds ?? 0;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `AMRAP · ${m} min${s > 0 ? ` ${s} s` : ''}`;
}

/** "1 round", "14 rounds". */
export const roundsText = (n: number): string => `${n} ${n === 1 ? 'round' : 'rounds'}`;
