// The lock-screen card (iOS Live Activity + Dynamic Island) worked out from the log. Pure (no React, no native).
//
// The app works out every card ahead of time: the set to do now, then the set after it as if ✓ had been tapped
// with the numbers shown, and so on to the end (approved Live Activity boards, 2026-11-24). Swift only draws the
// first step that has no queued ✓ yet and appends a tick to the queue, so all the logging rules stay here and in
// @caltracker/shared. The ticks are applied later by applyLockTicks, exactly like the in-app ✓
// (completeSetWith with the pre-filled values), and upload through the usual sync.
//
// Order is the app's: the page holding the newest tick while it still has open sets (a superset: the next
// exercise with sets left, the rule of the app's own move after a tick), then the next open page, wrapping round to any page skipped earlier.
// There is no rest timer: after ✓ the card goes straight to the next set.
import {
  completeSetWith,
  formatDistance,
  formatDuration,
  formatSideWeight,
  groupDropSets,
  isBodyweightLoad,
  type loggerSetValues,
  loadStyleOf,
  needsPick,
  resolveSetValues,
  stepName,
  supersetNextStep,
  type LogBlockDoc,
  type LogExerciseDoc,
  type LogSetDoc,
  type ProgressionHistory,
  type SetValues,
  type WorkoutLogDoc,
  weightUnitOf,
  type UnitsLike,
} from '@caltracker/shared';
import { latestTickedSetId } from './coach-watch';
import type { LastResults } from './log-api';
import {
  buildSections,
  fieldsFor,
  headerLines,
  isPageOpen,
  prefillSets,
  sideOpts,
  supersetRounds,
  roundOfSet,
  type FlowPage,
  type FlowPlace,
  type FlowSection,
} from './log-flow-model';
import { orList } from './workouts';

/** Bumped when the card's shape changes; Swift ignores a plan it doesn't know. */
export const LOCK_CARD_VERSION = 1;

/** The deep link scheme (app.json "scheme"). */
const SCHEME = 'caltracker';

/** A card never holds more steps than this (a very long workout shows the rest once the app has caught up). */
const MAX_STEPS = 300;

export type LockSegment = 'done' | 'current' | 'todo';

/**
 * What the round button does: ✓ logs the set; "Choose in app" (a pick-one group with nothing picked) and "Enter in
 * app" (a set with no numbers to save yet) open the app on it instead.
 */
export type LockAction = 'tick' | 'choose' | 'open';

export type LockNext = {
  /** "Next:" or, inside a superset, "Then". Empty for the workout's last set. */
  prefix: string;
  /** "A2" before the text in a superset, else null. */
  tag: string | null;
  /** "Set 3 · 45 lb × 10", "Seated Cable Row · 70 lb × 12", "Last set of the workout". */
  text: string;
};

/** One card: the set to do now. Every string is ready to draw. */
export type LockStep = {
  /** The set ✓ logs; null for "Choose in app". */
  setId: string | null;
  action: LockAction;
  /** The round button's words: "Done", "Choose in app", "Enter in app". */
  actionLabel: string;
  /** Tapping the card (or the button when it can't log): opens the app on this set. */
  url: string;
  workout: string;
  /** "Exercise 3 of 6", "Superset A · Round 2 of 3", "Pick one · 6 of 6". */
  header: string;
  /** The exercise's number in a superset ("1", "2"), else null. */
  tag: string | null;
  exercise: string;
  /** "Set 2 of 4", "Warm-up 1 of 2", "Drop 1 of 1"; null in a superset's working sets (the header has the round). */
  setLine: string | null;
  /** The numbers in parts; "×" and "·" are drawn muted: ["45 lb", "×", "10"], ["Bodyweight", "×", "12"], ["45 s"]. */
  amount: string[];
  /** The progress bar: the exercise's sets, or a superset's rounds. */
  segments: LockSegment[];
  next: LockNext | null;
  /** The Dynamic Island's small pill: "RDL · 2/4" and "45 × 10". */
  compactLeading: string;
  compactTrailing: string;
  /** What ✓ saves (the app's pre-fill for this set); null unless action is "tick". */
  values: SetValues | null;
};

/** After the last set: "All sets done · Upper body A · 6 of 6 exercises" with Finish. */
export type LockDone = { title: string; line: string; actionLabel: string; url: string; compactTrailing: string };

/** Everything the phone's lock screen needs until the app runs again. */
export type LockCardPlan = {
  v: number;
  logId: string;
  /** The log's revision the plan was worked out from: Swift never replaces a plan with an older one. */
  revision: number;
  workout: string;
  steps: LockStep[];
  done: LockDone;
};

/** One ✓ tapped on the lock screen, saved on the phone until the app applies it. */
export type LockTick = {
  /** Unique per tap, so the app can clear exactly the ticks it applied. */
  id: string;
  logId: string;
  setId: string;
  values: SetValues;
  /** When ✓ was tapped (ISO); the set's completedAt. */
  at: string;
};

// ---------------------------------------------------------------------------------------------------------------
// Links

/** "caltracker://log/<id>?set=<setId>": the logging screen on that set's page. */
export function lockLink(logId: string, setId?: string | null): string {
  const base = `${SCHEME}://log/${encodeURIComponent(logId)}`;
  return setId ? `${base}?set=${encodeURIComponent(setId)}` : base;
}

/** "caltracker://log/<id>?finish=1": the logging screen with its finish sheet open. */
export const lockFinishLink = (logId: string): string => `${SCHEME}://log/${encodeURIComponent(logId)}?finish=1`;

// ---------------------------------------------------------------------------------------------------------------
// Words

/** Gym names everyone shortens (the Dynamic Island pill is tiny). */
const KNOWN_SHORT: ReadonlyArray<[RegExp, string]> = [
  [/romanian dead ?lift/i, 'RDL'],
  [/overhead press|shoulder press|military press/i, 'OHP'],
  [/bulgarian split squat/i, 'BSS'],
];
/** Equipment words the pill can do without ("Dumbbell Bench Press" → "Bench Press"). */
const EQUIPMENT = /^(dumbbell|db|barbell|bb|cable|machine|kettlebell|kb|smith( machine)?|ez[- ]?bar|seated|standing)\s+/i;

/** The exercise as the Dynamic Island's pill says it: "RDL", "Bench Press". Swift cuts a long one short. */
export function compactName(name: string): string {
  const trimmed = name.trim();
  for (const [re, short] of KNOWN_SHORT) if (re.test(trimmed)) return short;
  let out = trimmed;
  while (EQUIPMENT.test(out) && out.replace(EQUIPMENT, '').trim() !== '') out = out.replace(EQUIPMENT, '');
  return out;
}

const bodyweightStyle = (ex: Pick<LogExerciseDoc, 'exerciseName' | 'trackingType'>) =>
  ex.trackingType === 'reps' || loadStyleOf(ex.exerciseName) === 'added';

/**
 * The set's numbers in parts, units per the client's kg/lb: ["45 lb", "×", "10"], ["Bodyweight", "×", "12"],
 * ["45 lb", "×", "to failure"], ["45 s"], ["1 mi"], ["45 lb", "·", "0:45"]. Empty when there is nothing to show.
 */
export function amountParts(ex: LogExerciseDoc, set: LogSetDoc, values: SetValues, units: UnitsLike): string[] {
  const fields = fieldsFor(ex);
  const load: string[] = [];
  // A reps-only bodyweight exercise has no weight field, but can carry added weight (the logger's "+LB").
  if (values.weightKg !== null && (fields.includes('weight') || isBodyweightLoad(ex))) load.push(formatSideWeight(values.weightKg, units, sideOpts(ex).weightPerSide));
  if (fields.includes('reps')) {
    const reps = values.reps !== null ? String(values.reps) : set.target.toFailure ? 'to failure' : null;
    if (reps !== null) {
      if (load.length === 0 && bodyweightStyle(ex)) load.push('Bodyweight');
      if (load.length > 0) load.push('×', reps);
      else load.push(values.reps !== null ? `${values.reps} ${values.reps === 1 ? 'rep' : 'reps'}` : reps);
    }
  }
  const parts: string[] = [...load];
  const more = [
    fields.includes('duration') && values.durationS !== null ? formatDuration(values.durationS) : null,
    fields.includes('distance') && values.distanceM !== null ? formatDistance(values.distanceM, units) : null,
  ].filter((p): p is string => p !== null);
  for (const p of more) {
    if (parts.length > 0) parts.push('·');
    parts.push(p);
  }
  return parts;
}

/** The pill's numbers, units dropped where the column is obvious: "45 × 10", "12 reps", "45 s", "1 mi". */
export function compactAmount(ex: LogExerciseDoc, values: SetValues, units: UnitsLike): string {
  const fields = fieldsFor(ex);
  const w = fields.includes('weight') && values.weightKg !== null ? formatSideWeight(values.weightKg, units, false).replace(/ (kg|lb)$/, '') : null;
  const r = fields.includes('reps') && values.reps !== null ? values.reps : null;
  if (w !== null && r !== null) return `${w} × ${r}`;
  if (w !== null) return `${w} ${weightUnitOf(units)}`;
  if (r !== null) return `${r} reps`;
  if (fields.includes('duration') && values.durationS !== null) return formatDuration(values.durationS);
  if (fields.includes('distance') && values.distanceM !== null) return formatDistance(values.distanceM, units);
  return '';
}

/** "Set 3", "Warm-up 2", "Drop 1": the shared step name without its "of N". */
const shortStepName = (ex: LogExerciseDoc, setIndex: number) => stepName(ex, setIndex).replace(/ of \d+$/, '');

// ---------------------------------------------------------------------------------------------------------------
// Where the client is

const pageAt = (sections: readonly FlowSection[], at: FlowPlace): FlowPage | undefined => sections[at.section]?.pages[at.page];

/**
 * The page the card is on: the newest tick's page while it has open sets (pick-one: still to pick, or picked with
 * sets left), else the next open page after it, wrapping round to one skipped earlier; before any tick, the first
 * open page. Null when every set is ticked.
 */
export function lockPlace(log: WorkoutLogDoc, sections: readonly FlowSection[]): FlowPlace | null {
  const flat: FlowPlace[] = sections.flatMap((s, si) => s.pages.map((_, pi) => ({ section: si, page: pi })));
  if (flat.length === 0) return null;
  const latest = latestTickedSetId(log);
  let from = 0;
  if (latest !== null) {
    const bi = log.blocks.findIndex((b) => b.exercises.some((e) => e.sets.some((x) => x.id === latest)));
    const k = flat.findIndex((p) => pageAt(sections, p)?.blockIndex === bi);
    if (k >= 0) from = k;
  }
  for (let i = 0; i < flat.length; i += 1) {
    const p = flat[(from + i) % flat.length];
    const page = pageAt(sections, p);
    if (page && isPageOpen(log, page)) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Cards

const EMPTY = (v: SetValues) => v.reps === null && v.weightKg === null && v.durationS === null && v.distanceM === null;

/** A card with where it sits; `short` is its set's "Set 3" (null for a pick). */
type Built = { step: LockStep; blockIndex: number; exerciseIndex: number; kind: FlowPage['kind']; short: string | null };

function segmentsOf(block: LogBlockDoc, ex: LogExerciseDoc, set: LogSetDoc, round: number, superset: boolean): LockSegment[] {
  if (superset) {
    // Rounds by working set (warm-ups ride in round 1), the same as the logger's round cards.
    const current = roundOfSet(block, set.id) ?? round;
    return supersetRounds(block).map((r) => {
      const sets = r.entries.flatMap((e) => e.setIndexes.map((i) => block.exercises[e.exerciseIndex].sets[i]));
      if (r.round === current) return 'current';
      return sets.every((s) => s.completedAt !== null) ? 'done' : 'todo';
    });
  }
  return groupDropSets(ex.sets).map((g) => {
    const all = [g.set, ...g.drops];
    if (all.some((s) => s.id === set.id)) return 'current';
    return all.every((s) => s.completedAt !== null) ? 'done' : 'todo';
  });
}

function buildStep(
  log: WorkoutLogDoc,
  sections: readonly FlowSection[],
  at: FlowPlace,
  units: UnitsLike,
  last: LastResults,
  history: ProgressionHistory | undefined,
  prefill: typeof loggerSetValues,
): Built | null {
  const page = pageAt(sections, at);
  const block = page ? log.blocks[page.blockIndex] : undefined;
  if (!page || !block) return null;
  const header = headerLines(log, sections, at).subtitle.replace(/ ▾$/, '');
  if (page.kind === 'option' && needsPick(block)) {
    const names = orList(block.exercises.map((e) => e.exerciseName));
    return {
      blockIndex: page.blockIndex,
      exerciseIndex: -1,
      kind: page.kind,
      short: null,
      step: {
        setId: null,
        action: 'choose',
        actionLabel: 'Choose in app',
        url: lockLink(log.id, block.exercises[0]?.sets[0]?.id ?? null),
        workout: log.name,
        header,
        tag: null,
        exercise: names,
        // The header already says "Pick one · 7 of 7".
        setLine: null,
        amount: [],
        segments: [],
        next: null,
        compactLeading: 'Pick one',
        compactTrailing: '',
        values: null,
      },
    };
  }
  const cursor = supersetNextStep(log, page.blockIndex);
  if (!cursor) return null;
  const ex = block.exercises[cursor.exerciseIndex];
  const set = ex?.sets[cursor.setIndex];
  if (!ex || !set) return null;
  const progression = history ? { history, units } : undefined;
  // The same pre-fill the logging screen's boxes show (and its ✓ saves): last time, with Auto progression's weight.
  const values = prefill(ex, set.id, prefillSets(ex, last, progression), weightUnitOf(units));
  const superset = page.kind === 'superset';
  // The exercise's number only (no A1 / B1 letter, logger-changes board); the Live Activity can't show its colour.
  const tag = superset ? String(cursor.exerciseIndex + 1) : null;
  const amount = amountParts(ex, set, values, units);
  const canTick = !EMPTY(values) || (set.target.toFailure && fieldsFor(ex).includes('reps'));
  const segments = segmentsOf(block, ex, set, cursor.round, superset);
  const n = segments.indexOf('current') + 1;
  const ofLine = superset && set.setType === 'normal' ? null : stepName(ex, cursor.setIndex);
  const failure = set.target.toFailure && values.reps !== null ? ' · to failure' : '';
  return {
    blockIndex: page.blockIndex,
    exerciseIndex: cursor.exerciseIndex,
    kind: page.kind,
    short: shortStepName(ex, cursor.setIndex),
    step: {
      setId: set.id,
      action: canTick ? 'tick' : 'open',
      actionLabel: canTick ? 'Done' : 'Enter in app',
      url: lockLink(log.id, set.id),
      workout: log.name,
      header,
      tag,
      exercise: ex.exerciseName,
      setLine: ofLine === null ? (failure ? 'To failure' : null) : `${ofLine}${failure}`,
      amount,
      segments,
      next: null,
      compactLeading: `${compactName(ex.exerciseName)} · ${Math.max(1, n)}/${segments.length}`,
      compactTrailing: compactAmount(ex, values, units),
      values: canTick ? values : null,
    },
  };
}

/** The line under a card about the card after it. */
function nextLine(cur: Built, next: Built | null): LockNext {
  if (!next) return { prefix: '', tag: null, text: 'Last set of the workout' };
  const s = next.step;
  if (s.action === 'choose') return { prefix: 'Next:', tag: null, text: `Pick one · ${s.exercise}` };
  const numbers = s.amount.join(' ');
  const withNumbers = (what: string) => (numbers ? `${what} · ${numbers}` : what);
  if (next.blockIndex === cur.blockIndex && cur.kind === 'superset') {
    return { prefix: 'Then', tag: s.tag, text: withNumbers(s.exercise) };
  }
  if (next.blockIndex === cur.blockIndex && next.exerciseIndex === cur.exerciseIndex && next.short) {
    return { prefix: 'Next:', tag: null, text: withNumbers(next.short) };
  }
  return { prefix: 'Next:', tag: s.tag, text: withNumbers(s.exercise) };
}

/** Exercises counted like the start page: each exercise, a pick-one group once. "6 of 6 exercises". */
function exerciseCount(log: WorkoutLogDoc): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const b of log.blocks) {
    const items = b.kind === 'choice' ? [b.exercises.find((e) => e.id === b.pickedExerciseId) ?? null] : b.exercises;
    for (const e of items) {
      total += 1;
      if (e && e.sets.length > 0 && e.sets.every((s) => s.completedAt !== null)) done += 1;
    }
  }
  return { done, total };
}

/**
 * The lock-screen card for a workout in progress: every card from the set to do now to the last, each worked out as
 * if the ones before it were ticked with their shown numbers, and the "All sets done" card. Null when the workout
 * isn't in progress or has no sets (no card then). `nowMs` stamps the simulated ticks (they never leave this
 * function: the real ones come from applyLockTicks).
 */
export function lockCardPlan(
  log: WorkoutLogDoc,
  units: UnitsLike,
  last: LastResults,
  history: ProgressionHistory | undefined,
  nowMs: number,
  /** Android passes the logger's own (loggerSetValues: a bodyweight exercise's added weight too); iPhone's card keeps the plain one. */
  prefill: typeof loggerSetValues = resolveSetValues,
): LockCardPlan | null {
  if (log.status !== 'in_progress') return null;
  if (!log.blocks.some((b) => b.exercises.some((e) => e.sets.length > 0))) return null;
  const built: Built[] = [];
  let sim = log;
  let tick = Math.max(nowMs, ...log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.map((s) => (s.completedAt ? Date.parse(s.completedAt) || 0 : 0)))));
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const sections = buildSections(sim);
    const at = lockPlace(sim, sections);
    if (!at) break;
    const b = buildStep(sim, sections, at, units, last, history, prefill);
    if (!b) break;
    built.push(b);
    // Nothing can follow a card the app must handle (a pick, numbers to type) until the app has done it.
    if (b.step.action !== 'tick' || !b.step.setId || !b.step.values) break;
    tick += 1;
    const next = completeSetWith(sim, b.step.setId, b.step.values, new Date(tick).toISOString());
    if (next === sim) break;
    sim = next;
  }
  const steps = built.map((b, i) => {
    const after = built[i + 1] ?? null;
    // A last card that can't log (pick, type) says nothing about after; a last ✓ card says it is the last.
    const next = after || b.step.action === 'tick' ? nextLine(b, after) : null;
    return { ...b.step, next };
  });
  const count = exerciseCount(sim);
  return {
    v: LOCK_CARD_VERSION,
    logId: log.id,
    revision: log.revision,
    workout: log.name,
    steps,
    done: {
      title: 'All sets done',
      line: `${log.name} · ${count.done} of ${count.total} ${count.total === 1 ? 'exercise' : 'exercises'}`,
      actionLabel: 'Finish',
      url: lockFinishLink(log.id),
      compactTrailing: 'Done',
    },
  };
}

/** The card Swift shows now: the first step without a queued ✓ (null: all done). Mirrors LockCardCore.swift. */
export function currentLockStep(plan: LockCardPlan, ticks: readonly LockTick[]): LockStep | null {
  const queued = new Set(ticks.filter((t) => t.logId === plan.logId).map((t) => t.setId));
  return plan.steps.find((s) => s.setId === null || !queued.has(s.setId)) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// Ticks from the lock screen

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The queue as Swift saved it; anything unreadable is dropped (never a crash on the way in). */
export function parseLockTicks(json: string | null | undefined): LockTick[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((t: unknown): LockTick[] => {
    if (typeof t !== 'object' || t === null) return [];
    const o = t as Record<string, unknown>;
    const v = (typeof o.values === 'object' && o.values !== null ? o.values : {}) as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.logId !== 'string' || typeof o.setId !== 'string' || typeof o.at !== 'string') return [];
    if (Number.isNaN(Date.parse(o.at))) return [];
    return [{ id: o.id, logId: o.logId, setId: o.setId, at: o.at, values: { reps: num(v.reps), weightKg: num(v.weightKg), durationS: num(v.durationS), distanceM: num(v.distanceM) } }];
  });
}

/**
 * Applies the lock screen's ✓s to the log, oldest first, exactly as the in-app ✓: completeSetWith with the numbers the
 * card showed (a set ticked or changed in the app meanwhile keeps what it has). `handled` are the ticks to clear from
 * the queue: this log's (applied, or no longer applicable), and any for a log that isn't this one any more.
 */
export function applyLockTicks(log: WorkoutLogDoc, ticks: readonly LockTick[]): { log: WorkoutLogDoc; handled: string[]; applied: number } {
  let next = log;
  let applied = 0;
  const sorted = [...ticks].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const t of sorted) {
    if (t.logId !== log.id || log.status !== 'in_progress') continue;
    const after = completeSetWith(next, t.setId, t.values, t.at);
    if (after !== next) applied += 1;
    next = after;
  }
  // A tick older than something done in the app since must not make the workout look idle sooner (auto-finish).
  if (next !== log && Date.parse(next.lastActivityAt) < Date.parse(log.lastActivityAt)) next = { ...next, lastActivityAt: log.lastActivityAt };
  return { log: next, handled: ticks.map((t) => t.id), applied };
}

/** Profile's "Lock-screen card" as saved on the phone: on unless switched off. */
export function parseLockCardPref(raw: string | null): boolean {
  return raw !== 'off';
}
