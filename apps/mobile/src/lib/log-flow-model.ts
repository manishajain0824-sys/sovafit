// What the logging screens show, worked out from the log. Pure (no React): the components only draw it.
//
// The workout is a list of SECTIONS (the coach's sections; a workout without sections is one unnamed section).
// Each section opens with a "Start section" page, then its PAGES, swiped left and right:
//   * a straight exercise is one page,
//   * a superset is one page (all its exercises, round by round),
//   * a pick-one group is one page per option (logging an option picks it).
// Every rule (pre-fill, pick-one, rounds, drops, counting) comes from @caltracker/shared; this file only lays it out.
import {
  addedLabel,
  isAddedExercise,
  isBodyweightLoad,
  targetFieldsFor,
  countsWeightTimesReps,
  exerciseBadges,
  setColumns,
  showsWeightPerSide,
  weightUnitLabel,
  formatSideWeight,
  completeSetWith,
  logSetCount,
  completedSetCount,
  canRemoveLogSet,
  addLogRound,
  cursorStep,
  dropButtonState,
  dropHint,
  supersetDropState,
  supersetDropHint,
  dropPlan,
  addDropSet,
  supersetRoundSets,
  updateActual,
  distanceUnitFor,
  formatClock,
  formatResult,
  formatSetsSummary,
  fromMeters,
  isSubstituteLocked,
  otherSubstituteOptions,
  substituteChoices,
  substitutedFrom,
  isBlockDone,
  isChoiceLocked,
  kgToInput,
  isAssistedName,
  loadStyleOf,
  liveExercises,
  needsPick,
  openSetCount,
  pickChoice,
  CLIENT_HOLD_NOTE,
  heldHintForLogExercise,
  prefillLastTime,
  progressionHint,
  prefillWeightKg,
  resolveSetValues,
  roundRestSeconds,
  sectionRuns,
  suggestionForLogExercise,
  toKg,
  toMeters,
  toggleSet,
  type ActualPatch,
  type LogBlockDoc,
  type LogExerciseDoc,
  type LogSetDoc,
  type ProgressionHistory,
  type SetValues,
  type StepField,
  type PlanChangeItem,
  type WorkoutLogDoc,
  exerciseSetProgress,
  weightUnitOf,
  blockHeading,
  type UnitsLike,
  cardioSpeed,
  inclineInput,
  isCardio,
  levelInput,
  rowWords,
  stepName,
  type CardioSpeed,
  supersetNextStep,
} from '@caltracker/shared';
import type { Feeling } from '@caltracker/shared';
import { ambiguousComma, parseActualInput } from './active-log-logic';
import type { LastResultSet, LastResults } from './log-api';
import { orList, supersetLetters } from './workouts';
import './weight-wording';

// ---------------------------------------------------------------------------------------------------------------
// Sections and pages

export type FlowPage =
  | { kind: 'straight'; key: string; blockIndex: number }
  | { kind: 'superset'; key: string; blockIndex: number; /** 1-based among the section's supersets. */ number: number }
  /** A pick-one group: one page, with a switch between its options (only the chosen one's sets show). */
  | { kind: 'option'; key: string; blockIndex: number; options: number };

export type FlowSection = {
  key: string;
  /** The coach's section name; null for a workout without sections (or exercises added after the last section). */
  name: string | null;
  /** What the header and the start page call it: the section name, else the workout's name. */
  title: string;
  blockIndexes: number[];
  pages: FlowPage[];
  /** "1 exercise", "3 supersets · 6 exercises", "Pick one of 3". */
  countLine: string;
  /** Every page done (a pick-one group counts once it is picked and its sets are ticked). */
  done: boolean;
};

/** The heading over exercises added after the coach's sections (it was "More exercises", which read as a button). */
export const ADDED_EXERCISES_TITLE = 'Added exercises';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function countLine(blocks: readonly LogBlockDoc[]): string {
  if (blocks.length === 1 && blocks[0].kind === 'choice') {
    return `Pick one of ${blocks[0].exercises.length}`;
  }
  const supersets = blocks.filter((b) => b.kind === 'superset').length;
  const exercises = blocks.reduce((n, b) => n + (b.kind === 'choice' ? 1 : b.exercises.length), 0);
  const parts = [supersets > 0 ? plural(supersets, 'superset') : null, plural(exercises, 'exercise')];
  if (blocks.some((b) => b.kind === 'choice')) parts.push('pick one');
  return parts.filter((p): p is string => p !== null).join(' · ');
}

/** The pages of the blocks given (in order): one per straight block and superset, one per pick-one option. */
function pagesOf(log: WorkoutLogDoc, blockIndexes: readonly number[]): FlowPage[] {
  const pages: FlowPage[] = [];
  let supersets = 0;
  for (const bi of blockIndexes) {
    const block = log.blocks[bi];
    if (block.kind === 'superset') {
      supersets += 1;
      pages.push({ kind: 'superset', key: block.id, blockIndex: bi, number: supersets });
    } else if (block.kind === 'choice') {
      pages.push({ kind: 'option', key: block.id, blockIndex: bi, options: block.exercises.length });
    } else {
      pages.push({ kind: 'straight', key: block.id, blockIndex: bi });
    }
  }
  return pages;
}

/** The workout's sections in order. An empty log (an unplanned workout before its first exercise) has one. */
export function buildSections(log: WorkoutLogDoc): FlowSection[] {
  const runs = sectionRuns(log.blocks, log.sections);
  if (runs.length === 0) {
    return [{ key: 'none-0', name: null, title: log.name, blockIndexes: [], pages: [], countLine: plural(0, 'exercise'), done: false }];
  }
  return runs.map((run, r) => {
    const blocks = run.blockIndexes.map((i) => log.blocks[i]);
    const name = run.section?.name ?? null;
    return {
      key: run.section ? `${run.section.id}-${r}` : `none-${r}`,
      name,
      title: name ?? (runs.length === 1 ? log.name : ADDED_EXERCISES_TITLE),
      blockIndexes: run.blockIndexes,
      pages: pagesOf(log, run.blockIndexes),
      countLine: countLine(blocks),
      done: blocks.every(isBlockDone),
    };
  });
}

export type FlowPlace = { section: number; page: number };

/** Where a page is now, after the log changed: found again by its key, else the same spot (clamped). */
export function placeAfterChange(sections: readonly FlowSection[], prev: { sectionKey: string; pageKey: string | null; at: FlowPlace }): FlowPlace {
  for (let s = 0; s < sections.length; s += 1) {
    const p = prev.pageKey === null ? -1 : sections[s].pages.findIndex((x) => x.key === prev.pageKey);
    if (p >= 0) return { section: s, page: p };
  }
  const s = sections.findIndex((x) => x.key === prev.sectionKey);
  const section = s >= 0 ? s : Math.min(prev.at.section, sections.length - 1);
  const pages = sections[section]?.pages.length ?? 0;
  return { section: Math.max(0, section), page: Math.max(0, Math.min(prev.at.page, pages - 1)) };
}

/** True when a page still has something to tick (an unpicked pick-one group counts as open). */
export function isPageOpen(log: WorkoutLogDoc, page: FlowPage): boolean {
  const block = log.blocks[page.blockIndex];
  if (!block) return false;
  return needsPick(block) || !isBlockDone(block);
}

/** Where the workout picks up: the first open page, else null. */
export function resumePlace(log: WorkoutLogDoc, sections: readonly FlowSection[]): FlowPlace | null {
  for (let s = 0; s < sections.length; s += 1) {
    const pages = sections[s].pages;
    for (let p = 0; p < pages.length; p += 1) {
      if (isPageOpen(log, pages[p])) return { section: s, page: p };
    }
  }
  return null;
}

/** The first page of the workout (the first section with pages), or null for an empty workout. */
export function firstPlace(sections: readonly FlowSection[]): FlowPlace | null {
  const s = sections.findIndex((x) => x.pages.length > 0);
  return s >= 0 ? { section: s, page: 0 } : null;
}

/** Where Start (or Continue) lands: straight on the first open set's page, else the first page. */
export function startPlace(log: WorkoutLogDoc, sections: readonly FlowSection[]): FlowPlace | null {
  return resumePlace(log, sections) ?? firstPlace(sections);
}

/**
 * What a page is called in "Next: …" and on Today: the exercise; in a superset the exercise of its next set (no A1 /
 * B1 letter any more: exercises are told apart by colour and number on the page, logger-changes board); a pick-one
 * group's pick, else its options ("Bike sprints or Sled push").
 */
export function pageLabel(log: WorkoutLogDoc, page: FlowPage): string {
  const block = log.blocks[page.blockIndex];
  if (!block) return '';
  if (page.kind === 'superset') {
    const i = cursorStep(block)?.exerciseIndex ?? 0;
    return block.exercises[i]?.exerciseName ?? '';
  }
  if (page.kind === 'option') {
    const picked = block.exercises.find((e) => e.id === block.pickedExerciseId);
    return picked ? picked.exerciseName : orList(block.exercises.map((e) => e.exerciseName));
  }
  return block.exercises[0]?.exerciseName ?? '';
}

/**
 * What comes next in a workout in progress, for Today's "6 of 19 sets · next: Romanian Deadlift": the first open
 * page, or null when all is ticked.
 */
export function nextUpLabel(log: WorkoutLogDoc): string | null {
  const sections = buildSections(log);
  const at = resumePlace(log, sections);
  const page = at ? sections[at.section]?.pages[at.page] : undefined;
  return page ? pageLabel(log, page) || null : null;
}

/** The page holding a set (a pick-one option's set: that group's page), or null when the set is gone. */
export function placeOfSet(log: WorkoutLogDoc, sections: readonly FlowSection[], setId: string): FlowPlace | null {
  const bi = log.blocks.findIndex((b) => b.exercises.some((e) => e.sets.some((x) => x.id === setId)));
  if (bi < 0) return null;
  for (let s = 0; s < sections.length; s += 1) {
    const p = sections[s].pages.findIndex((x) => x.blockIndex === bi);
    if (p >= 0) return { section: s, page: p };
  }
  return null;
}

/** A set's exercise as Today names it ("Leg Press", in a superset too); null when the set is gone. */
export function exerciseLabelOfSet(log: WorkoutLogDoc, setId: string): string | null {
  const bi = log.blocks.findIndex((b) => b.exercises.some((e) => e.sets.some((x) => x.id === setId)));
  const block = log.blocks[bi];
  if (!block) return null;
  const i = block.exercises.findIndex((e) => e.sets.some((x) => x.id === setId));
  return block.exercises[i]?.exerciseName || null;
}

/** The bottom button: "Next: Leg Extension", or Finish workout on the last page. */
export function nextAction(log: WorkoutLogDoc, sections: readonly FlowSection[], at: FlowPlace): { kind: 'next'; label: string; to: FlowPlace } | { kind: 'finish' } {
  const next = afterDone(sections, at);
  if (next.kind === 'finish') return { kind: 'finish' };
  const to = next.kind === 'page' ? { section: at.section, page: next.page } : { section: next.section, page: 0 };
  const page = sections[to.section]?.pages[to.page];
  return { kind: 'next', label: page ? `Next: ${pageLabel(log, page)}` : 'Next', to };
}

/** Unticked sets on a page (of the option shown on a pick-one page), for "2 sets not ticked". */
export function openSetsOnPage(log: WorkoutLogDoc, page: FlowPage): { count: number; logExerciseIds: string[] } {
  const block = log.blocks[page.blockIndex];
  if (!block) return { count: 0, logExerciseIds: [] };
  const exercises =
    page.kind === 'option' ? [block.exercises.find((e) => e.id === block.pickedExerciseId) ?? block.exercises[0]].filter((e): e is LogExerciseDoc => !!e) : block.exercises;
  return {
    count: exercises.reduce((n, e) => n + e.sets.filter((x) => x.completedAt === null).length, 0),
    logExerciseIds: exercises.map((e) => e.id),
  };
}

/** "2 sets not ticked". */
export function notTickedTitle(n: number): string {
  return `${plural(n, 'set')} not ticked`;
}

/**
 * The logger's header: "Lower Body · Main" over "Exercise 1 of 5 ▾" (a superset: "Superset A · Round 2 of 3 ▾", the
 * round of the set to do now, as the logger's move after a tick goes; a pick-one group: "Pick one · 5 of 5 ▾"). Pages are counted across the whole
 * workout. The ▾ opens the list of every exercise.
 */
export function headerLines(log: WorkoutLogDoc, sections: readonly FlowSection[], at: FlowPlace): { title: string; subtitle: string } {
  const section = sections[at.section];
  const title = section?.name ? `${log.name} · ${section.name}` : log.name;
  const all = sections.flatMap((s) => s.pages);
  const before = sections.slice(0, at.section).reduce((n, s) => n + s.pages.length, 0);
  const n = before + at.page + 1;
  const page = section?.pages[at.page];
  const block = page ? log.blocks[page.blockIndex] : undefined;
  if (page?.kind === 'superset' && block) {
    const letter = supersetLetters(log.blocks)[page.blockIndex] ?? 'A';
    const total = supersetRounds(block).length;
    const at = supersetNextStep(log, page.blockIndex);
    const round = Math.min(total, (at ? roundOfSet(block, at.setId) : null) ?? total);
    return { title, subtitle: `Superset ${letter} · Round ${Math.max(1, round)} of ${Math.max(1, total)} ▾` };
  }
  if (page?.kind === 'option') return { title, subtitle: `Pick one · ${n} of ${all.length} ▾` };
  return { title, subtitle: `Exercise ${n} of ${all.length} ▾` };
}

/** "" (under a minute), "12 min in", "1 h 5 min in". */
export function elapsedLabel(startedAt: string, nowMs: number): string {
  const min = Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 60_000));
  // Nothing under a minute (approved LT1 board): the header stays quiet until there is time to show.
  if (Number.isNaN(min) || min < 1) return '';
  if (min < 60) return `${min} min in`;
  return `${Math.floor(min / 60)} h ${min % 60} min in`;
}

export type AfterDone = { kind: 'page'; page: number } | { kind: 'section'; section: number } | { kind: 'finish' };

/**
 * Where Next goes: the next page of the section; after the section's last page, the next section's first page (an
 * empty section is skipped); after the last page, the finish sheet.
 */
export function afterDone(sections: readonly FlowSection[], at: FlowPlace): AfterDone {
  const pages = sections[at.section]?.pages ?? [];
  const next = at.page + 1;
  if (next < pages.length) return { kind: 'page', page: next };
  for (let s = at.section + 1; s < sections.length; s += 1) if (sections[s].pages.length > 0) return { kind: 'section', section: s };
  return { kind: 'finish' };
}

/**
 * One page back (-1) or forward (+1), crossing into the previous or next section, without logging anything. Null at
 * either end of the workout.
 */
export function stepPlace(sections: readonly FlowSection[], at: FlowPlace, delta: -1 | 1): FlowPlace | null {
  const page = at.page + delta;
  if (page >= 0 && page < (sections[at.section]?.pages.length ?? 0)) return { section: at.section, page };
  for (let s = at.section + delta; s >= 0 && s < sections.length; s += delta) {
    const n = sections[s].pages.length;
    if (n > 0) return { section: s, page: delta < 0 ? n - 1 : 0 };
  }
  return null;
}

/** What the ‹ and › buttons (and the swipe past a section's edge) say: "Next page", "Previous section: Warm-Up". */
export function stepLabel(sections: readonly FlowSection[], at: FlowPlace, delta: -1 | 1): string | null {
  const to = stepPlace(sections, at, delta);
  if (!to) return null;
  const dir = delta < 0 ? 'Previous' : 'Next';
  return to.section === at.section ? `${dir} page` : `${dir} section: ${sections[to.section].title}`;
}

// ---------------------------------------------------------------------------------------------------------------
// The "Start section" list and the workout overview

export type StartItem = {
  logExerciseId: string;
  exerciseId: string;
  name: string;
  /** "35 lb × 12, 45 lb × 12" (the coach's targets). */
  summary: string;
  /** "×4": warm-up and working sets (a drop continues its set). */
  count: string;
  /** "or: Machine Assisted Pull Up" when the coach added a substitute. */
  substitute: string | null;
  done: boolean;
  /** Where it is in the log (logger v2's overview jumps there). */
  blockIndex: number;
  exerciseIndex: number;
  /** Its rows ticked of all its rows (shared exerciseSetProgress; logger v2's overview shows "2/3"). */
  progress: { done: number; total: number; started: boolean; complete: boolean };
};

export type StartGroup =
  | { kind: 'straight'; key: string; item: StartItem }
  | { kind: 'superset'; key: string; items: StartItem[]; /** "SUPERSET · ROUND 1 OF 3" (shared blockHeading). */ heading: string }
  | { kind: 'choice'; key: string; items: StartItem[] };

/** A log set as the plan's set, so the preview's one-line summary words it exactly the same. */
const asPlanSet = (s: Pick<LogSetDoc, 'setType' | 'target'>, i: number) => ({
  id: String(i),
  setType: s.setType,
  targetRepsMin: s.target.repsMin,
  targetRepsMax: s.target.repsMax,
  targetWeightKg: s.target.weightKg,
  targetDurationS: s.target.durationS,
  targetDistanceM: s.target.distanceM,
  toFailure: s.target.toFailure,
  restSeconds: s.target.restSeconds ?? 0,
  note: null,
});

export type SubstituteModel = {
  /** "Machine Assisted Pull Up" (or "A or B"): the options not being done now. */
  otherNames: string;
  /** The planned exercise's name while a substitute is being done, else null. */
  doingInsteadOf: string | null;
  /** A set is ticked: the choice can no longer change. */
  locked: boolean;
};

/** The coach-added substitutes of an exercise, or null when it has none. */
export function substituteOf(ex: LogExerciseDoc): SubstituteModel | null {
  const others = otherSubstituteOptions(ex);
  if (others.length === 0) return null;
  return {
    otherNames: orList(others.map((o) => o.exerciseName)),
    doingInsteadOf: substitutedFrom(ex)?.exerciseName ?? null,
    locked: isSubstituteLocked(ex),
  };
}

export type SubstituteCard = {
  substituteId: string | null;
  /** "Planned" or "Substitute". */
  kind: string;
  name: string;
  /** The option's planned sets in one line ("85 lb × 12, 115 lb × 12"). */
  summary: string;
  /** The coach's note on the substitute, when the plan carries one. */
  note: string | null;
  chosen: boolean;
};

/** The cards of the "Which one are you doing?" sheet: the planned exercise first, then the coach's substitutes. */
export function substituteCards(ex: LogExerciseDoc, units: UnitsLike): SubstituteCard[] {
  return substituteChoices(ex).map((c) => {
    const option = ex.substituteOptions.find((o) => o.substituteId === c.substituteId)!;
    return {
      substituteId: c.substituteId,
      kind: c.planned ? 'Planned' : 'Substitute',
      name: c.exerciseName,
      summary: formatSetsSummary(option.sets.map(asPlanSet), option.trackingType, units, sideOpts(option)).text,
      note: option.note !== null && option.note.trim() !== '' ? option.note : null,
      chosen: c.chosen,
    };
  });
}

function startItem(ex: LogExerciseDoc, units: UnitsLike, blockIndex: number, exerciseIndex: number): StartItem {
  const summary = formatSetsSummary(ex.sets.map(asPlanSet), ex.trackingType, units, sideOpts(ex));
  const sub = substituteOf(ex);
  return {
    logExerciseId: ex.id,
    exerciseId: ex.exerciseId,
    name: ex.exerciseName,
    summary: summary.text,
    count: `×${summary.count}`,
    substitute: sub ? `or: ${sub.otherNames}` : null,
    done: ex.sets.every((s) => s.completedAt !== null),
    blockIndex,
    exerciseIndex,
    progress: exerciseSetProgress(ex),
  };
}

export function startGroups(log: WorkoutLogDoc, section: FlowSection, units: UnitsLike): StartGroup[] {
  return section.blockIndexes.map((bi) => {
    const block = log.blocks[bi];
    const items = block.exercises.map((ex, i) => startItem(ex, units, bi, i));
    if (block.kind === 'superset') return { kind: 'superset', key: block.id, items, heading: blockHeading(block) ?? 'SUPERSET' };
    if (block.kind === 'choice') return { kind: 'choice', key: block.id, items };
    return { kind: 'straight', key: block.id, item: items[0] };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Set rows

export type CellModel = {
  field: StepField;
  /** Column heading on a straight page ("LB", "REPS", "TIME", "MI"; "LB EACH", "REPS EACH" for an each-side exercise). */
  heading: string;
  /** The unit as words under a superset's cell ("lb", "reps", "m:ss", "mi"; "lb each", "reps each" for each side). */
  unit: string;
  /** What is stored, as the box shows it ("" when nothing is typed yet). */
  value: string;
  /** What ✓ would save (the pre-fill), shown greyed in an empty box. */
  placeholder: string;
  /** Drawn before a number in the box ("+" for weight added to the body, logger v2); none on the current logger. */
  prefix?: string;
  /** Logger v2, an assisted exercise's weight box: the number is help (VoiceOver says "assist", not "weight"). */
  assist?: true;
  /** Logger v2: "lifted" under a set's number, a set ticked as a lifted weight before a swap to an assisted exercise. */
  note?: 'lifted';
};

/**
 * The faint text in an empty box. A ticked row shows none (only what was saved), except logger v2's added weight
 * (`prefix`): a ticked bodyweight set with no added weight (empty or 0, e.g. ticked before a swap to a bodyweight
 * exercise) reads "BW", never a blank box.
 */
export function cellPlaceholder(cell: Pick<CellModel, 'placeholder' | 'prefix'>, done: boolean): string {
  return done && cell.prefix === undefined ? '' : cell.placeholder;
}

/** The text in an empty box, ticked or not: the faint suggestion, else "–" (never a blank box). */
export function boxPlaceholder(cell: Pick<CellModel, 'placeholder' | 'prefix'>, done: boolean): string {
  return cellPlaceholder(cell, done) || '\u2013';
}

export type RowTag = 'normal' | 'warmup' | 'drop' | 'failure';

export type RowModel = {
  setId: string;
  setIndex: number;
  /** "1", "W" or "↓ Drop" (a set to failure shows its number only): the first column. */
  tag: string;
  tagKind: RowTag;
  /** A drop (to failure or not) sits indented under the set above. */
  indented: boolean;
  /** "Set 2", "Warm-up 1", "Drop set": for screen readers. */
  name: string;
  done: boolean;
  cells: CellModel[];
  /** What ✓ saves into the actuals still empty. */
  values: SetValues;
  /** The shared rule allows removing it (not the only set of the exercise). */
  deletable: boolean;
  /** Last time's numbers for this set ("57.5 × 8"), matched by kind and order; null when there are none. */
  last: string | null;
  /** The next set to do on a superset page: the set after the last tick (ticking exercise 1 moves this to exercise 2). */
  current: boolean;
  /** Its set menu offers "Add drop set": an exercise with weight, and not a warm-up (never cardio). */
  canDrop: boolean;
  /** Logger v2, an assisted exercise: this set was ticked as a lifted weight before the swap (its cell says "lifted"). */
  lifted?: true;
  /** Cardio only: the average speed and pace from the row's time and distance (typed or pre-filled), else null. */
  speed?: CardioSpeed | null;
};

const FIELD_ORDER: readonly StepField[] = ['weight', 'reps', 'duration', 'distance', 'incline', 'level'];

/**
 * Weight per side (approved LG3 board): every weight of the exercise reads "35 lb each", the column "LB EACH". The
 * number is the plates on one side, never a total. Only for an exercise that measures weight (shared rule).
 */
export function sideOpts(ex: Pick<LogExerciseDoc, 'trackingType' | 'weightPerSide'>): { weightPerSide: boolean } {
  return { weightPerSide: showsWeightPerSide(ex) };
}

function cellFor(field: StepField, set: LogSetDoc, values: SetValues, units: UnitsLike, eachSide: boolean, perSide = false): CellModel {
  const each = eachSide ? ' each' : '';
  switch (field) {
    case 'weight': {
      const show = (v: number | null) => (v === null ? '' : String(kgToInput(v, weightUnitOf(units))));
      // "lb each" says it all for Weight per side ("each" is about the reps then).
      return { field, heading: weightUnitOf(units).toUpperCase(), unit: perSide ? weightUnitLabel(units, true) : `${weightUnitOf(units)}${each}`, value: show(set.actualWeightKg), placeholder: show(values.weightKg) };
    }
    case 'reps': {
      const show = (v: number | null) => (v === null ? '' : String(v));
      return { field, heading: 'REPS', unit: `reps${each}`, value: show(set.actualReps), placeholder: show(values.reps) };
    }
    case 'duration': {
      const show = (v: number | null) => (v === null ? '' : formatClock(v));
      return { field, heading: 'TIME', unit: 'm:ss', value: show(set.actualDurationS), placeholder: show(values.durationS) };
    }
    case 'distance': {
      const unit = distanceUnitFor(units);
      const show = (v: number | null) => (v === null ? '' : String(fromMeters(v, unit)));
      return { field, heading: unit.toUpperCase(), unit, value: show(set.actualDistanceM), placeholder: show(values.distanceM) };
    }
    // Cardio extras (optional): treadmill incline in %, a bike / rower / stair machine's level.
    case 'incline':
      return { field, heading: 'INCLINE %', unit: '%', value: inclineInput(set.actualInclinePct), placeholder: inclineInput(values.inclinePct) };
    case 'level':
      return { field, heading: 'LEVEL', unit: 'level', value: levelInput(set.actualLevel), placeholder: levelInput(values.level) };
  }
}

/** The fields a tracking type logs, weight first ("135 × 8"). A type this build doesn't know logs as the fallback (reps). */
export function fieldsFor(ex: Pick<LogExerciseDoc, 'trackingType'>): StepField[] {
  const keep = targetFieldsFor(ex.trackingType) as readonly string[];
  return FIELD_ORDER.filter((f) => keep.includes(f));
}

const DELETABLE_AT = '1970-01-01T00:00:00.000Z';

/** The sets the shared rule lets go (canRemoveLogSet: an exercise keeps at least one working set; warm-ups don't count). */
function deletableSets(ex: LogExerciseDoc): Set<string> {
  return new Set(ex.sets.filter((s) => canRemoveLogSet(ex, s.id)).map((s) => s.id));
}

/** Last time's set for each of these sets, matched by kind and order (2nd warm-up to 2nd warm-up, 1st drop to 1st drop). */
function lastFor(sets: readonly LogSetDoc[], lastSets: readonly LastResultSet[]): Array<LastResultSet | null> {
  const seen: Record<string, number> = {};
  return sets.map((set) => {
    const n = (seen[set.setType] = (seen[set.setType] ?? 0) + 1);
    return lastSets.filter((l) => l.setType === set.setType)[n - 1] ?? null;
  });
}

/** "57.5 × 8", "12", "0:45": last time's set without units (the column heading says them). */
export function lastCellText(l: LastResultSet | null, trackingType: LogExerciseDoc['trackingType'], units: UnitsLike): string | null {
  if (!l) return null;
  const text = formatResult({ reps: l.actualReps, weightKg: l.actualWeightKg, durationS: l.actualDurationS, distanceM: l.actualDistanceM }, trackingType, units);
  return text ? text.replace(/ (kg|lb)\b/g, '').replace(/ reps?\b/g, '') : null;
}

/** Weight on a bodyweight exercise (pull-ups, dips) is weight added to the body, and optional. */
const isBodyweight = (ex: Pick<LogExerciseDoc, 'exerciseName'>) => loadStyleOf(ex.exerciseName) === 'added';

/**
 * One row per set of the exercise, or only the sets at `setIndexes` (a superset round). `lastSets` is what the pre-fill
 * reads (last time, with Auto progression's suggestion); `lastTime` is last time's own numbers, for the Last time
 * column (defaults to `lastSets`).
 */
export function setRows(
  ex: LogExerciseDoc,
  units: UnitsLike,
  lastSets: readonly LastResultSet[],
  setIndexes?: readonly number[],
  lastTime: readonly LastResultSet[] = lastSets,
): RowModel[] {
  const fields = fieldsFor(ex);
  const eachSide = ex.eachSide === true;
  const { weightPerSide } = sideOpts(ex);
  // The headings are the shared set columns' ("LB EACH | REPS EACH | TIME"; "LB EACH"), one per field logged.
  const headings = new Map(setColumns(ex.trackingType, units, { eachSide, weightPerSide, perSide: ex.perSide }).map((c) => [c.field, c.heading]));
  const cardio = isCardio(ex.trackingType);
  const indexes = setIndexes ?? ex.sets.map((_, i) => i);
  const lastBySet = lastFor(ex.sets, lastTime);
  const bodyweight = isBodyweight(ex);
  return indexes.map((si) => {
    const set = ex.sets[si];
    const values = resolveSetValues(ex, set.id, lastSets, weightUnitOf(units));
    const working = ex.sets.slice(0, si + 1).filter((s) => s.setType === 'normal').length;
    const warmups = ex.sets.slice(0, si + 1).filter((s) => s.setType === 'warmup').length;
    // A drop (to failure or not) reads "↓ Drop" and sits indented; a normal set to failure shows its number only ("3"); the line under "Sets" names it (failureSetsLine).
    const isDrop = set.setType === 'drop';
    const tagKind: RowTag = set.setType === 'warmup' ? 'warmup' : isDrop ? 'drop' : set.target.toFailure ? 'failure' : 'normal';
    const tag = tagKind === 'warmup' ? 'W' : tagKind === 'drop' ? '↓ Drop' : String(working);
    // Cardio is one session ("Session"), or intervals once there is more than one row.
    const name = cardio
      ? stepName(ex, si)
      : tagKind === 'warmup'
        ? `Warm-up ${warmups}`
        : tagKind === 'normal'
          ? `Set ${working}`
          : tagKind === 'drop'
            ? set.target.toFailure
              ? 'Drop set to failure'
              : 'Drop set'
            : `Set ${working} to failure`;
    return {
      setId: set.id,
      setIndex: si,
      tag,
      tagKind,
      indented: isDrop,
      name,
      done: set.completedAt !== null,
      // A ticked set shows only what was saved: never the greyed pre-fill.
      cells: fields.map((f) => {
        const base = cellFor(f, set, values, units, eachSide, weightPerSide);
        let cell = { ...base, heading: headings.get(f) ?? base.heading };
        // Nothing to suggest: say what goes in the box ("max" reps on a drop to failure, "+ kg" added weight, which is
        // optional). Short, so they fit a phone's box; the screen reader hears it in full (set-table.tsx).
        if (cell.placeholder === '' && f === 'reps' && isDrop && set.target.toFailure) cell = { ...cell, placeholder: 'max' };
        if (cell.placeholder === '' && f === 'weight' && bodyweight) cell = { ...cell, placeholder: `+ ${weightUnitOf(units)}` };
        return set.completedAt === null ? cell : { ...cell, placeholder: '' };
      }),
      values,
      deletable: deletableSets(ex).has(set.id),
      last: lastCellText(lastBySet[si] ?? null, ex.trackingType, units),
      current: false,
      // Cardio has intervals, never drop sets.
      canDrop: !cardio && dropPlan(ex, set.id, weightUnitOf(units), lastSets) !== null,
      // In the user's distance unit (both unit preferences, #157): km/h or mph.
      speed: cardio ? cardioSpeed(set.actualDurationS ?? values.durationS, set.actualDistanceM ?? values.distanceM, units) : null,
    };
  });
}

/**
 * The sets the "Delete a set" sheet offers for an exercise: every set the shared rule lets go (not the only one),
 * named with its numbers so two drop sets can be told apart ("Set 2 · 135 lb × 8").
 */
export function deleteChoices(ex: LogExerciseDoc, units: UnitsLike, lastSets: readonly LastResultSet[]): Array<{ setId: string; title: string }> {
  return setRows(ex, units, lastSets)
    .filter((r) => r.deletable)
    .map((r) => {
      const parts = r.cells.flatMap((c) => {
        // Only a number: a word hint ("max", "+ kg") is not a value.
        const v = c.value || (/^[\d.,:]+$/.test(c.placeholder) ? c.placeholder : '');
        if (!v) return [];
        return [c.field === 'duration' ? v : `${v} ${c.unit}`];
      });
      // Cardio's numbers aren't multiplied: "Session · 30:00 · 3 km".
      return { setId: r.setId, title: parts.length > 0 ? `${r.name} · ${parts.join(isCardio(ex.trackingType) ? ' · ' : ' × ')}` : r.name };
    });
}

/** "Rest 1:00": the coach's rest between this exercise's sets (its working sets' longest), or null. */
export function restLine(ex: LogExerciseDoc): string | null {
  const secs = Math.max(0, ...ex.sets.filter((s) => s.setType !== 'drop').map((s) => s.target.restSeconds ?? 0));
  return secs > 0 ? `Rest ${formatClock(secs)}` : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Pages

export type ExerciseModel = {
  exerciseIndex: number;
  /** Cardio (treadmill, bike...): one session with intervals, no sets or drop sets. */
  cardio: boolean;
  /** "Sets" / "+ Add set", or "Session" / "+ Add interval" for cardio (shared rowWords). */
  words: { heading: string; add: string };
  logExerciseId: string;
  exerciseId: string;
  name: string;
  /** Its number in a superset ("1", "2": shown in its colour), else null. */
  label: string | null;
  note: string | null;
  restLine: string | null;
  /** The coach's substitutes for this exercise (see substituteOf). */
  substitute: SubstituteModel | null;
  swappedFromExerciseId: string | null;
  lastTime: readonly LastResultSet[];
  /** "Last: 55 lb × 10" (last time's first working set), or null without one (no "First time": approved SS board). */
  lastLine: string | null;
  /** Auto progression's suggestion, "Suggested 140 lb · ↑ +5 lb", or null. */
  progression: string | null;
  /** The coach's "Each side" and "Tempo 3-1-1-0" badges under the name (shared exerciseBadges), and their help line. */
  badges: string[];
  badgeHelp: string | null;
};

/** Auto progression for the pre-fill: the client's recent sessions (empty when off) and their units. */
export type Progression = { history: ProgressionHistory; units: UnitsLike };

/** Last time as the pre-fill reads it for this exercise: with Auto progression's suggested weight, if any. */
export function prefillSets(ex: LogExerciseDoc, last: LastResults, progression?: Progression): readonly LastResultSet[] {
  const sets = last[ex.exerciseId]?.sets ?? [];
  return progression ? prefillLastTime(ex, sets, progression.history, weightUnitOf(progression.units)) : sets;
}

/**
 * "Suggested 140 lb · ↑ +5 lb" for an exercise Auto progression moves (or CLIENT_HOLD_NOTE when a flag holds the
 * increase), else null. The suggestion only while the first working set
 * actually shows that weight: a set ticked before the history loaded (offline, slow signal) carries its own weight
 * forward, and then the line would name a number the boxes don't use.
 */
export function progressionLine(ex: LogExerciseDoc, last: LastResults, progression?: Progression): string | null {
  if (!progression) return null;
  // An open flag holds the increase: say so in neutral words (never the coach's caution text).
  if (heldHintForLogExercise(ex, progression.history, weightUnitOf(progression.units), '')) return CLIENT_HOLD_NOTE;
  const s = suggestionForLogExercise(ex, progression.history, weightUnitOf(progression.units));
  const first = ex.sets.find((x) => x.setType === 'normal');
  if (!s || !first) return null;
  if (resolveSetValues(ex, first.id, prefillSets(ex, last, progression), weightUnitOf(progression.units)).weightKg !== prefillWeightKg(s.weightKg, weightUnitOf(progression.units))) return null;
  return `Suggested ${formatSideWeight(s.weightKg, progression.units, sideOpts(ex).weightPerSide)} · ${progressionHint(s, weightUnitOf(progression.units))}`;
}

export type StraightPageModel = { kind: 'straight'; exercise: ExerciseModel; rows: RowModel[]; allDone: boolean; /** "↓ Drop set" beside "+ Add set". */ drop: DropButton };

/**
 * How a round shows (approved Superset boards SS1–SS5):
 * - done: folded into one line (✓ Round 1 · 45 × 12 · 15 × 12), tap to open;
 * - partial: not the current round but with a set still open ("Round 2 · 1 left"), open until folded;
 * - current: the card "Round 3 of 4" holding the set after the last tick;
 * - future: after the current round with nothing ticked; its heading and suggested numbers are faded.
 */
export type RoundKind = 'done' | 'partial' | 'current' | 'future';

export type RoundModel = {
  round: number;
  kind: RoundKind;
  /** "Round 3 of 4": the current and future rounds' heading. */
  heading: string;
  /** "Round 2": the fold line of a done or partial round. */
  title: string;
  /** The fold line's summary: "60 × 6 +↓ 45 × 8 · 20 × 12" (done) or "1 left" (partial). */
  summary: string;
  /** Each exercise with a set in this round (an uneven superset leaves the shorter one out of later rounds). */
  entries: Array<{ exerciseIndex: number; rows: RowModel[] }>;
  /**
   * The folded line's numbers, exercise by exercise (LG1 board, numbered: "(1) 90 × 8  (2) 90 × 12"): what was done
   * or typed, else the plan. A drop adds " +↓ 45 × 8" (`text`, for VoiceOver); `main` leaves the drops out and
   * `drops` counts them, for the folded line.
   */
  parts: Array<{ exerciseIndex: number; label: string; text: string; main: string; drops: number }>;
  /** A round partly done: "1 of 3 done · next (1) ↓ Drop" on its folded line; null otherwise. */
  progress: { done: number; total: number; next: { exerciseIndex: number; label: string; tag: string | null } } | null;
  /** "Rest 1:30", only when the rounds rest differently (else the page's intro says it once). */
  restLine: string | null;
  done: boolean;
};

export type SupersetPageModel = {
  kind: 'superset';
  blockId: string;
  /** "Superset A": the page's title. */
  heading: string;
  /** "Back to back, then rest 1:30" (one rest for every round), else "Back to back". */
  intro: string;
  /** The round of the set after the last tick (the last round when all are done). */
  currentRound: number;
  totalRounds: number;
  exercises: ExerciseModel[];
  /** The badges' explanation ("Each side: …"), under the first exercise that needs it, once per page. */
  helpAfter: Record<number, string>;
  rounds: RoundModel[];
  allDone: boolean;
  /** "↓ Drop set" beside "+ Add round": the picker, or why it is off. */
  drop: SupersetDrop;
};

/** A done set in short: "45 × 12", "12", "0:45" (the units are on the exercise rows). */
function setShort(set: LogSetDoc, trackingType: LogExerciseDoc['trackingType'], units: UnitsLike): string {
  return lastCellText({ setType: set.setType, actualReps: set.actualReps, actualWeightKg: set.actualWeightKg, actualDurationS: set.actualDurationS, actualDistanceM: set.actualDistanceM }, trackingType, units) ?? '–';
}

/** A row in short for a folded line: its numbers when done or typed, else what ✓ would save. */
function rowShort(row: RowModel, trackingType: LogExerciseDoc['trackingType'], units: UnitsLike, set: LogSetDoc): string {
  const typed = set.actualReps !== null || set.actualWeightKg !== null || set.actualDurationS !== null || set.actualDistanceM !== null;
  const v = row.done || typed
    ? { actualReps: set.actualReps, actualWeightKg: set.actualWeightKg, actualDurationS: set.actualDurationS, actualDistanceM: set.actualDistanceM }
    : { actualReps: row.values.reps, actualWeightKg: row.values.weightKg, actualDurationS: row.values.durationS, actualDistanceM: row.values.distanceM };
  return lastCellText({ setType: set.setType, ...v }, trackingType, units) ?? '–';
}

/**
 * A folded round's line: each exercise's set in round order, a drop added as "+↓" ("60 × 6 +↓ 45 × 8 · 20 × 12").
 * The screen cuts a long one short with "…".
 */
export function roundSummary(block: LogBlockDoc, entries: ReadonlyArray<{ exerciseIndex: number; setIndexes: readonly number[] }>, units: UnitsLike): string {
  return entries
    .map((e) => {
      const ex = block.exercises[e.exerciseIndex];
      return e.setIndexes
        .map((si) => {
          const set = ex.sets[si];
          const short = setShort(set, ex.trackingType, units);
          return set.setType === 'drop' ? ` +↓ ${short}` : short;
        })
        .join('');
    })
    .join(' · ');
}

/** Which rounds are opened or folded by hand (a round's number to open or not); the rest follow their kind. */
export type FoldState = Readonly<Record<number, boolean>>;

/**
 * Shown open (approved LG1 board, owner's default): only the current round, until the client opens or folds one by
 * hand. Every round folds, the current one too.
 */
export function isRoundOpen(fold: FoldState, round: Pick<RoundModel, 'round' | 'kind'>): boolean {
  return fold[round.round] ?? round.kind === 'current';
}

/** Tapping a round's line: open it, or fold it again. Opening an old round never moves the header. */
export function toggleRound(fold: FoldState, round: Pick<RoundModel, 'round' | 'kind'>): FoldState {
  return { ...fold, [round.round]: !isRoundOpen(fold, round) };
}

/**
 * The current round moved on (a round finished, or an earlier set was unticked): the round left and the new current
 * round go back to their default, so the finished one folds and the next one opens. Other hand-made choices stay.
 */
export function foldAfterRoundChange(fold: FoldState, from: number, to: number): FoldState {
  if (from === to) return fold;
  const next: Record<number, boolean> = { ...fold };
  delete next[from];
  delete next[to];
  return next;
}

/** Every round open, or every round folded ("Expand all" / "Collapse all"). */
export function foldAll(rounds: ReadonlyArray<Pick<RoundModel, 'round'>>, open: boolean): FoldState {
  return Object.fromEntries(rounds.map((r) => [r.round, open]));
}

/** "Collapse all" while any round is open, else "Expand all". */
export function anyRoundOpen(fold: FoldState, rounds: ReadonlyArray<Pick<RoundModel, 'round' | 'kind'>>): boolean {
  return rounds.some((r) => isRoundOpen(fold, r));
}

export type OptionChoice = { logExerciseId: string; name: string; chosen: boolean };

export type OptionPageModel = {
  kind: 'option';
  blockId: string;
  /** The switch: every option, the one shown chosen. */
  choices: OptionChoice[];
  /** Something is picked (else the first option shows, and ticking it picks it). */
  picked: boolean;
  /** A set of the chosen option is ticked: the switch can no longer change. */
  locked: boolean;
  /** The option shown (the pick, else the first). */
  exercise: ExerciseModel;
  rows: RowModel[];
  allDone: boolean;
  drop: DropButton;
};

export type PageModel = StraightPageModel | SupersetPageModel | OptionPageModel;

/** The badges and help line the client sees under an exercise's name. */
export function badgesOf(ex: Pick<LogExerciseDoc, 'trackingType' | 'eachSide' | 'weightPerSide' | 'tempo'>): { badges: string[]; badgeHelp: string | null } {
  const { badges, help } = exerciseBadges(ex);
  return { badges, badgeHelp: help };
}

function lastLineOf(ex: LogExerciseDoc, sets: readonly LastResultSet[], units: UnitsLike): string | null {
  const l = sets.find((x) => x.setType === 'normal') ?? sets[0] ?? null;
  if (!l) return null;
  const opts = { ...sideOpts(ex), assist: isAssistedName(ex.exerciseName) };
  const text = formatResult({ reps: l.actualReps, weightKg: l.actualWeightKg, durationS: l.actualDurationS, distanceM: l.actualDistanceM }, ex.trackingType, units, opts);
  return text ? `Last: ${text}` : null;
}

function exerciseModel(
  ex: LogExerciseDoc,
  exerciseIndex: number,
  label: string | null,
  last: LastResults,
  progression: Progression | undefined,
  units: UnitsLike,
  /** "Added today" on an exercise added for this session only (shared addedLabel), else null. */
  added: string | null = null,
): ExerciseModel {
  const { badges, badgeHelp } = badgesOf(ex);
  const words = rowWords(ex.trackingType);
  return {
    exerciseIndex,
    cardio: isCardio(ex.trackingType),
    words: { heading: words.heading, add: words.add },
    logExerciseId: ex.id,
    exerciseId: ex.exerciseId,
    name: ex.exerciseName,
    label,
    note: ex.note,
    restLine: restLine(ex),
    substitute: substituteOf(ex),
    swappedFromExerciseId: ex.swappedFromExerciseId,
    lastTime: last[ex.exerciseId]?.sets ?? [],
    lastLine: lastLineOf(ex, last[ex.exerciseId]?.sets ?? [], units),
    progression: progressionLine(ex, last, progression),
    badges: added ? [added, ...badges] : badges,
    badgeHelp,
  };
}

/**
 * Rounds of a superset, counted by working sets only (the shared supersetRoundSets, the same rounds the shared flow
 * and the coach's grid use): round r is each exercise's r-th working set with its drops; every warm-up rides in
 * round 1.
 */
export const supersetRounds = supersetRoundSets;

/** The (working-set) round a set of a superset is in: warm-ups are in round 1; null when it isn't in the block. */
export function roundOfSet(block: LogBlockDoc, setId: string): number | null {
  for (const r of supersetRounds(block)) {
    for (const e of r.entries) if (e.setIndexes.some((i) => block.exercises[e.exerciseIndex]?.sets[i]?.id === setId)) return r.round;
  }
  return null;
}

export function buildPage(log: WorkoutLogDoc, page: FlowPage, units: UnitsLike, last: LastResults, history?: ProgressionHistory): PageModel {
  const block = log.blocks[page.blockIndex];
  const progression: Progression | undefined = history ? { history, units } : undefined;
  const lastOf = (ex: LogExerciseDoc) => prefillSets(ex, last, progression);
  const lastTimeOf = (ex: LogExerciseDoc) => last[ex.exerciseId]?.sets ?? [];

  if (page.kind === 'superset') {
    const letter = supersetLetters(log.blocks)[page.blockIndex] ?? 'A';
    const exercises = block.exercises.map((ex, i) => exerciseModel(ex, i, String(i + 1), last, progression, units, addedLabel(log, ex)));
    const plan = supersetRounds(block);
    const roundCount = plan.length;
    const cursor = cursorStep(block);
    const currentRound = (cursor ? roundOfSet(block, cursor.setId) : null) ?? Math.max(1, roundCount);
    // The shared rounds count working sets too (warm-ups ride in round 1).
    const rests = plan.map(({ round }) => roundRestSeconds(block, round));
    const oneRest = rests.every((r) => r === rests[0]);
    const rounds: RoundModel[] = plan.map(({ round, entries }, k) => {
      const rows = entries.map((e) => {
        const ex = block.exercises[e.exerciseIndex];
        return { exerciseIndex: e.exerciseIndex, rows: setRows(ex, units, lastOf(ex), e.setIndexes, lastTimeOf(ex)) };
      });
      const all = rows.flatMap((e) => e.rows);
      const done = all.every((r) => r.done);
      const left = all.filter((r) => !r.done).length;
      const kind: RoundKind =
        round === currentRound ? 'current' : done ? 'done' : round > currentRound && left === all.length ? 'future' : 'partial';
      const labelOf = (i: number) => exercises[i]?.label ?? '';
      const parts = rows.map((e) => {
        const ex = block.exercises[e.exerciseIndex];
        const shorts = e.rows.map((r) => ({ drop: r.tagKind === 'drop', short: rowShort(r, ex.trackingType, units, ex.sets[r.setIndex]) }));
        const text = shorts.map((x) => (x.drop ? ` +↓ ${x.short}` : x.short)).join('');
        // The folded line shows the main numbers only, and the round's drops as one count at its end (owner, 30 Nov).
        const main = shorts.filter((x) => !x.drop).map((x) => x.short).join(' ');
        const drops = shorts.filter((x) => x.drop).length;
        return { exerciseIndex: e.exerciseIndex, label: labelOf(e.exerciseIndex), text, main, drops };
      });
      const firstOpen = rows.flatMap((e) => e.rows.map((r) => ({ e, r }))).find((x) => !x.r.done);
      const doneCount = all.length - left;
      const progress =
        firstOpen && doneCount > 0
          ? {
              done: doneCount,
              total: all.length,
              next: {
                exerciseIndex: firstOpen.e.exerciseIndex,
                label: labelOf(firstOpen.e.exerciseIndex),
                tag: firstOpen.r.tagKind === 'warmup' || firstOpen.r.tagKind === 'drop' ? firstOpen.r.tag : null,
              },
            }
          : null;
      return {
        parts,
        progress,
        round,
        kind,
        heading: `Round ${round} of ${roundCount}`,
        title: `Round ${round}`,
        summary: kind === 'done' ? roundSummary(block, entries, units) : `${left} left`,
        entries: rows,
        restLine: !oneRest && rests[k] > 0 ? `Rest ${formatClock(rests[k])}` : null,
        done,
      };
    });
    // The set after the last tick is outlined, so the client's eye moves with the round (exercise 1, 2, next round).
    for (const r of rounds) for (const e of r.entries) for (const row of e.rows) row.current = cursor !== null && row.setId === cursor.setId;
    const helpAfter: Record<number, string> = {};
    const said = new Set<string>();
    for (const ex of exercises) {
      if (ex.badgeHelp && !said.has(ex.badgeHelp)) {
        said.add(ex.badgeHelp);
        helpAfter[ex.exerciseIndex] = ex.badgeHelp;
      }
    }
    return {
      kind: 'superset',
      blockId: block.id,
      heading: `Superset ${letter}`,
      intro: oneRest && rests[0] > 0 ? `Back to back, then rest ${formatClock(rests[0])}` : 'Back to back',
      currentRound,
      totalRounds: rounds.length,
      exercises,
      helpAfter,
      rounds,
      allDone: isBlockDone(block),
      drop: supersetDrop(block, units, lastOf),
    };
  }

  if (page.kind === 'option') {
    const shownIndex = Math.max(0, block.exercises.findIndex((e) => e.id === block.pickedExerciseId));
    const ex = block.exercises[shownIndex];
    return {
      kind: 'option',
      blockId: block.id,
      choices: block.exercises.map((e, i) => ({ logExerciseId: e.id, name: e.exerciseName, chosen: i === shownIndex })),
      picked: block.pickedExerciseId !== null,
      locked: isChoiceLocked(block),
      exercise: exerciseModel(ex, shownIndex, null, last, progression, units, addedLabel(log, ex)),
      rows: setRows(ex, units, lastOf(ex), undefined, lastTimeOf(ex)),
      allDone: block.pickedExerciseId !== null && isBlockDone(block),
      drop: dropButton(ex, units, lastOf(ex)),
    };
  }

  const ex = block.exercises[0];
  return {
    kind: 'straight',
    exercise: exerciseModel(ex, 0, null, last, progression, units, addedLabel(log, ex)),
    rows: setRows(ex, units, lastOf(ex), undefined, lastTimeOf(ex)),
    allDone: isBlockDone(block),
    drop: dropButton(ex, units, lastOf(ex)),
  };
}

/** Dots under the pages: done, current or to do. */
export function pageDots(log: WorkoutLogDoc, section: FlowSection, current: number): Array<'done' | 'current' | 'todo'> {
  return section.pages.map((p, i) => (i === current ? 'current' : isPageOpen(log, p) ? 'todo' : 'done'));
}

// ---------------------------------------------------------------------------------------------------------------
// Edits that touch several sets, or pick on the way

/**
 * The edit a ✓ (or a typed number) on a pick-one option makes first: picks that option when nothing is picked yet,
 * or switches to it while the current pick has no ticked set. The shared rule refuses once the pick is locked.
 */
export function pickingFirst(log: WorkoutLogDoc, blockId: string, logExerciseId: string, nowIso: string): WorkoutLogDoc {
  const block = log.blocks.find((b) => b.id === blockId);
  if (!block || block.kind !== 'choice' || block.pickedExerciseId === logExerciseId) return log;
  return pickChoice(log, blockId, logExerciseId, nowIso);
}

/**
 * "+ Add round" on a superset (approved SS5 board): every exercise is topped up to the longest one, then each gets one
 * more set (the shared addLogRound, the same on the coach's session logger).
 */
export const addRound = addLogRound;

/**
 * Where a drop for this set would go and what it starts with, and adding it: the shared rule (@caltracker/shared
 * logs/drops, the same on the coach's session logger): after the set's own drops, at 75% of the set above rounded down
 * to the plate step, the same reps.
 */
export { addDropSet, dropPlan };

/**
 * A set row's menu (its ···): Add drop set above Delete set (approved SS3 board). Delete set is always
 * there; on the exercise's last set it is off, with the reason (logger-changes board).
 */
export function setMenu(
  row: Pick<RowModel, 'canDrop' | 'deletable'>,
): Array<{ key: 'add-drop' | 'delete-set'; title: string; destructive?: boolean; disabled?: boolean; reason?: string }> {
  return [
    ...(row.canDrop ? [{ key: 'add-drop' as const, title: 'Add drop set' }] : []),
    row.deletable
      ? { key: 'delete-set' as const, title: 'Delete set', destructive: true }
      : { key: 'delete-set' as const, title: 'Delete set', destructive: true, disabled: true, reason: LAST_SET_REASON },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// ↓ Drop set button, superset drop picker, delete with Undo (approved logger-changes board, coach Luca)

/** Why a set's "Delete set" is off: the shared rule keeps an exercise's last working set. */
export const LAST_SET_REASON = 'An exercise keeps at least 1 set. To drop the exercise, use Remove exercise in its ··· menu.';

export type DropButton = { kind: 'ready'; afterSetId: string; hint: string } | { kind: 'off'; reason: string } | { kind: 'none' };

/**
 * The visible "↓ Drop set" beside "+ Add set" (shared dropButtonState): the drop goes after the exercise's last set
 * (and its drops), ticked or not (owner, 30 Nov). Off, with its reason, for an exercise with no weight and when 75% is
 * under one plate step.
 */
export function dropButton(ex: LogExerciseDoc, units: UnitsLike, lastSets: readonly LastResultSet[]): DropButton {
  // Cardio has intervals, never drop sets: no button at all (not a greyed one).
  if (isCardio(ex.trackingType)) return { kind: 'none' };
  const state = dropButtonState(ex, weightUnitOf(units), lastSets);
  return state.kind === 'ready' ? { kind: 'ready', afterSetId: state.setId, hint: dropHint(state) } : { kind: 'off', reason: dropHint(state) };
}

/** "Both exercises" (two) or "All exercises" (three or four): the picker's every-exercise row. */
export function allDropTitle(count: number): string {
  return count === 2 ? 'Both exercises' : 'All exercises';
}

export type DropChoice = {
  exerciseIndex: number;
  logExerciseId: string;
  /** The set in that round the drop follows (its working set), or null when it can't take one. */
  afterSetId: string | null;
  name: string;
  /** "60 → 45 lb" when it can take one, else why not ("no round 3 set"). */
  detail: string;
  enabled: boolean;
};

export type SupersetDrop =
  | { kind: 'off'; reason: string }
  | {
      kind: 'ready';
      title: string;
      subtitle: string;
      /** The line under the buttons. */
      hint: string;
      choices: DropChoice[];
      /** "Both exercises · one drop each", only when every exercise of the round can take one. */
      all: { title: string; detail: string } | null;
    };

/**
 * "↓ Drop set" beside "+ Add round" (shared supersetDropState): which exercise of the last round takes the drop
 * (owner, 30 Nov: always the last round, ticked or not). One with no set in it is greyed with its reason; "Both / All
 * exercises" only when all of them can.
 */
export function supersetDrop(block: LogBlockDoc, units: UnitsLike, lastOf: (ex: LogExerciseDoc) => readonly LastResultSet[]): SupersetDrop {
  // Keyed by the log exercise: the same exercise can sit in a superset twice.
  const byLogId = new Map(block.exercises.map((e) => [e.id, e]));
  const state = supersetDropState(block, weightUnitOf(units), (_exerciseId, logExerciseId) => {
    const ex = byLogId.get(logExerciseId);
    return ex ? lastOf(ex) : [];
  });
  if (state.kind === 'blocked') return { kind: 'off', reason: supersetDropHint(state) };
  const choices: DropChoice[] = state.choices.map((c) => {
    const exerciseIndex = c.number - 1;
    const ex = block.exercises[exerciseIndex];
    const base = { exerciseIndex, logExerciseId: c.logExerciseId, afterSetId: c.setId, name: c.exerciseName };
    if (c.reason !== null || !c.plan || !ex) return { ...base, detail: c.reason ?? '', enabled: false };
    // From the set just above (the working set, or its last drop) to where the drop starts.
    const above = ex.sets.find((x) => x.id === c.plan!.afterId) ?? ex.sets[0];
    const values = resolveSetValues(ex, above.id, lastOf(ex), weightUnitOf(units));
    const fromKg = above.actualWeightKg ?? values.weightKg;
    const unit = cellFor('weight', above, values, units, ex.eachSide === true, sideOpts(ex).weightPerSide).unit;
    const detail = c.plan.weightKg === null || fromKg === null ? 'weight to type' : `${kgToInput(fromKg, weightUnitOf(units))} → ${kgToInput(c.plan.weightKg, weightUnitOf(units))} ${unit}`;
    return { ...base, detail, enabled: true };
  });
  return {
    kind: 'ready',
    title: 'Drop set for which exercise?',
    subtitle: `It goes after your ${state.roundLabel} set.`,
    hint: supersetDropHint(state),
    choices,
    all: state.all ? { title: allDropTitle(choices.length), detail: 'one drop each' } : null,
  };
}

/**
 * The Undo toast after deleting a set: "Set 2 deleted · 140 lb × 6" (what it holds, else its plan), saying when its
 * drops went too; in a superset with the exercise's name.
 */
export function deletedSetMessage(row: RowModel, dropsWithIt: number, exerciseName: string | null): string {
  const parts = row.cells.flatMap((c) => {
    const v = c.value || (/^[\d.,:]+$/.test(c.placeholder) ? c.placeholder : '');
    if (!v) return [];
    if (c.field === 'weight') return [`${v} ${c.unit.split(' ')[0]}`];
    if (c.field === 'distance') return [`${v} ${c.unit}`];
    return [v];
  });
  const what = exerciseName ? `${exerciseName} ${row.name.charAt(0).toLowerCase()}${row.name.slice(1)}` : row.name;
  const drops = dropsWithIt === 0 ? '' : dropsWithIt === 1 ? ' and its drop set' : ` and its ${dropsWithIt} drop sets`;
  return `${what}${drops} deleted${parts.length > 0 ? ` · ${parts.join(' × ')}` : ''}`;
}

const isEmpty = (v: SetValues) => v.reps === null && v.weightKg === null && v.durationS === null && v.distanceM === null;

export type MarkAllPlan = {
  /** Open sets it ticks. */
  tick: number;
  /** Open sets it leaves: no numbers to save yet (nothing typed, no coach target, no last time). */
  skip: number;
  /** Of the skipped sets, how many have reps or time but wait for a weight (an added weight exercise): not "no numbers". */
  waitingForWeight?: number;
  /**
   * Of the sets it ticks, weight-and-reps ones (shared countsWeightTimesReps) that get no weight (reps only: could be
   * bodyweight, so allowed).
   */
  noWeight: number;
};

/** What "Mark all" would do, for its question (markAllQuestion). Auto progression's suggestion counts as a number. */
export function markAllPlan(
  log: WorkoutLogDoc,
  logExerciseIds: readonly string[],
  last: LastResults,
  progression?: Progression,
): MarkAllPlan {
  const done = markAll(log, logExerciseIds, last, DELETABLE_AT, progression);
  const exercises = (l: WorkoutLogDoc) => l.blocks.flatMap((b) => b.exercises.filter((e) => logExerciseIds.includes(e.id)));
  const open = (l: WorkoutLogDoc) => exercises(l).flatMap((e) => e.sets).filter((x) => x.completedAt === null).length;
  const wasOpen = new Set(exercises(log).flatMap((e) => e.sets.filter((x) => x.completedAt === null).map((x) => x.id)));
  const noWeight = exercises(done)
    .filter((e) => countsWeightTimesReps(e.trackingType))
    .flatMap((e) => e.sets)
    .filter((x) => wasOpen.has(x.id) && x.completedAt !== null && x.actualWeightKg === null).length;
  const tick = open(log) - open(done);
  const waitingForWeight = exercises(done).reduce((sum, e) => {
    const rows = prefillSets(e, last, progression);
    const unit = progression ? weightUnitOf(progression.units) : undefined;
    return sum + e.sets.filter((x) => {
      if (x.completedAt !== null || !wasOpen.has(x.id)) return false;
      const values = resolveSetValues(e, x.id, rows, unit);
      return !isEmpty(values) && waitsForWeight(done, e, values);
    }).length;
  }, 0);
  return { tick, skip: open(done), ...(waitingForWeight > 0 ? { waitingForWeight } : {}), noWeight };
}

/** "Tick 4 sets with these numbers?" and, when some get no weight or are left, says so. */
export function markAllQuestion(plan: MarkAllPlan): { title: string; message: string | null } {
  const title = `Tick ${plural(plan.tick, 'set')} with these numbers?`;
  const lines: string[] = [];
  if (plan.noWeight > 0) lines.push(`${plural(plan.noWeight, 'set')} ${plan.noWeight === 1 ? 'has' : 'have'} no weight.`);
  const waiting = plan.waitingForWeight ?? 0;
  const bare = plan.skip - waiting;
  if (bare > 0) {
    lines.push(`${plural(bare, 'set')} ${bare === 1 ? 'has' : 'have'} no numbers yet, so ${bare === 1 ? 'it stays' : 'they stay'} unticked.`);
  }
  if (waiting > 0) {
    lines.push(`${plural(waiting, 'set')} ${waiting === 1 ? 'needs' : 'need'} a weight, so ${waiting === 1 ? 'it stays' : 'they stay'} unticked.`);
  }
  return { title, message: lines.length > 0 ? lines.join(' ') : null };
}

/**
 * "Mark all": ticks every open set of these exercises (in order), each with its pre-fill worked out from the doc as
 * it stands then, so a weight typed on set 1 carries into the sets after it. A set with nothing to save (no typed
 * number, no coach target, no last time) is left open.
 */
export function markAll(
  log: WorkoutLogDoc,
  logExerciseIds: readonly string[],
  last: LastResults,
  nowIso: string,
  progression?: Progression,
): WorkoutLogDoc {
  let next = log;
  for (const exId of logExerciseIds) {
    const setIds = next.blocks.flatMap((b) => b.exercises.filter((e) => e.id === exId).flatMap((e) => e.sets.map((s) => s.id)));
    for (const setId of setIds) {
      const ex = next.blocks.flatMap((b) => b.exercises).find((e) => e.id === exId);
      const set = ex?.sets.find((s) => s.id === setId);
      if (!ex || !set || set.completedAt !== null) continue;
      const values = resolveSetValues(ex, setId, prefillSets(ex, last, progression), (progression ? weightUnitOf(progression.units) : undefined));
      if (isEmpty(values) || waitsForWeight(next, ex, values)) continue;
      next = completeSetWith(next, setId, values, nowIso);
    }
  }
  return next;
}

/**
 * An exercise added this session (+ Exercise, e.g. into a superset) whose set has no weight to save: nothing typed
 * and no last time or plan to pre-fill it. A round ✓ or Mark all leaves such a set open (not done) rather than ticking
 * reps with no weight that the client never gave (code review, #96).
 */
export function waitsForWeight(log: WorkoutLogDoc, ex: LogExerciseDoc, values: SetValues): boolean {
  // A bodyweight (+LB) exercise's weight is optional: none means bodyweight alone, so it never waits.
  return isAddedExercise(log, ex) && targetFieldsFor(ex.trackingType).includes('weight') && values.weightKg === null && !isBodyweightLoad(ex);
}

/** The sets an edit ticked: open in `before`, ticked in `after`. */
export function newlyTicked(before: WorkoutLogDoc, after: WorkoutLogDoc): string[] {
  const open = new Set(before.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.filter((x) => x.completedAt === null).map((x) => x.id))));
  return after.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.filter((x) => x.completedAt !== null && open.has(x.id)).map((x) => x.id)));
}

const ACTUALS = ['actualReps', 'actualWeightKg', 'actualDurationS', 'actualDistanceM', 'actualInclinePct', 'actualLevel'] as const;

/**
 * Undo after "Mark all" (approved LG2 board: ticks at once, Undo for 5 seconds): each set it ticked goes back to open
 * with the numbers it had before (Mark all filled the empty ones). A set changed since Mark all (its numbers edited,
 * unticked, deleted) is left as it is, so Undo never wipes what the client typed afterwards. `after` is the log as
 * Mark all left it.
 */
export function undoMarkAll(
  log: WorkoutLogDoc,
  before: WorkoutLogDoc,
  after: WorkoutLogDoc,
  tickedIds: readonly string[],
  nowIso: string,
): WorkoutLogDoc {
  const setsOf = (l: WorkoutLogDoc) => new Map(l.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.map((x) => [x.id, x] as const))));
  const was = setsOf(before);
  const filled = setsOf(after);
  let next = log;
  for (const id of tickedIds) {
    const now = next.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets)).find((x) => x.id === id);
    const old = was.get(id);
    const marked = filled.get(id);
    if (!now || !old || !marked || now.completedAt === null) continue;
    if (ACTUALS.some((k) => now[k] !== marked[k])) continue;
    next = toggleSet(next, id, nowIso).log;
    next = updateActual(next, id, {
      actualReps: old.actualReps,
      actualWeightKg: old.actualWeightKg,
      actualDurationS: old.actualDurationS,
      actualDistanceM: old.actualDistanceM,
      // Cardio incline and level: back to what they were (empty when the set had none), like the other numbers.
      ...(marked.actualInclinePct !== old.actualInclinePct ? { actualInclinePct: old.actualInclinePct ?? null } : {}),
      ...(marked.actualLevel !== old.actualLevel ? { actualLevel: old.actualLevel ?? null } : {}),
    });
  }
  return next;
}

/** One Mark all, as Undo needs it: the log before and after, and the sets it ticked. */
export type MarkAllEdit = { before: WorkoutLogDoc; after: WorkoutLogDoc; ticked: string[] };

/**
 * The Undo bar after Mark all. A second Mark all while the bar is still up (within 5 s) joins the first instead of
 * replacing it (build 9 review): one bar, "9 sets ticked", and Undo takes back both. `id` changes each time, so the
 * bar's 5 s start again.
 */
export type MarkAllUndo = { id: number; edits: MarkAllEdit[]; ticked: number; left: number; noWeight: number; message: string };

/** The Undo bar after this Mark all: joined to the one still showing (`prev`), else on its own. Pure. */
export function stackMarkAllUndo(prev: MarkAllUndo | null, edit: MarkAllEdit, plan: Pick<MarkAllPlan, 'skip' | 'noWeight'>, id: number): MarkAllUndo {
  const edits = [...(prev?.edits ?? []), edit];
  const ticked = (prev?.ticked ?? 0) + edit.ticked.length;
  const noWeight = (prev?.noWeight ?? 0) + plan.noWeight;
  // What is left open is the latest count: the sets an earlier Mark all left may be ticked now.
  const left = plan.skip;
  return { id, edits, ticked, left, noWeight, message: markAllToast(ticked, left, noWeight) };
}

/** Undo of every Mark all on the bar, the latest first (undoMarkAll each). Pure. */
export function undoMarkAllStack(log: WorkoutLogDoc, undo: Pick<MarkAllUndo, 'edits'>, nowIso: string): WorkoutLogDoc {
  return [...undo.edits].reverse().reduce((l, e) => undoMarkAll(l, e.before, e.after, e.ticked, nowIso), log);
}

/** The Undo bar's line after Mark all: "5 sets ticked", how many got no weight, and how many stay open (no numbers yet). */
export function markAllToast(ticked: number, left: number, noWeight = 0): string {
  return [
    `${plural(ticked, 'set')} ticked`,
    ...(noWeight > 0 ? [`${noWeight} with no weight`] : []),
    ...(left > 0 ? [`${left} left open`] : []),
  ].join(' · ');
}

/**
 * What VoiceOver should say when a number box's reason changes (AccessibilityInfo.announceForAccessibility): the new
 * reason when the box becomes invalid or the reason changes, else null, so it is never repeated on every key.
 */
export function invalidAnnouncement(previous: string | null, next: string | null): string | null {
  return next !== null && next !== previous ? next : null;
}

export type FinishDraft = { feel: Feeling | null; note: string };

/**
 * The finish sheet's feeling and note: taken from the saved workout note only as the sheet opens. While it is open
 * the client's own typing wins, even when the saved note changes underneath (a save on blur, a sync), so nothing
 * typed is overwritten.
 */
export function sheetDraft(o: { wasVisible: boolean; visible: boolean; draft: FinishDraft; saved: FinishDraft }): FinishDraft {
  return o.visible && !o.wasVisible ? o.saved : o.draft;
}

export type TypedResult = { kind: 'ok'; patch: ActualPatch } | { kind: 'invalid'; message: string };

/** Set boxes that take a decimal (a comma in them is the decimal mark). */
const DECIMAL_FIELDS: ReadonlySet<StepField> = new Set(['weight', 'distance', 'incline']);

const FIELD_HINT: Record<StepField, string> = {
  weight: 'Numbers only',
  reps: 'Whole reps only',
  duration: 'Use m:ss, like 1:30',
  distance: 'Numbers only',
  incline: 'Incline is 0 to 40',
  level: 'Whole levels, 0 to 100',
};

/**
 * What a box's text means. Blank clears the field, except on a ticked set, where it is refused (the saved number
 * comes back when the box is left). Anything that can't be stored says why instead of being dropped silently.
 */
export function readTyped(field: StepField, text: string, units: UnitsLike, ticked: boolean): TypedResult {
  if (text.trim() === '') {
    return ticked ? { kind: 'invalid', message: 'A ticked set needs a number' } : { kind: 'ok', patch: typedPatch(field, null, units)! };
  }
  const v = parseActualInput(text, field);
  if (v === undefined || v === null) {
    // "1,250" in a decimal box: 1.25 or 1250? Never guessed; the hint gives both ways to type it.
    const both = DECIMAL_FIELDS.has(field) ? ambiguousComma(text) : null;
    if (both) return { kind: 'invalid', message: `Type ${both.whole} or ${both.decimal}` };
    const tooBig =
      (field === 'reps' && /^\d+$/.test(text.trim())) ||
      ((field === 'weight' || field === 'distance') && /^\d+([.,]\d*)?$/.test(text.trim()));
    return { kind: 'invalid', message: tooBig ? 'That’s more than a set can hold' : FIELD_HINT[field] };
  }
  const patch = typedPatch(field, v, units);
  return patch ? { kind: 'ok', patch } : { kind: 'invalid', message: 'That’s more than a set can hold' };
}

// ---------------------------------------------------------------------------------------------------------------
// Finish

export type FinishModel = {
  done: number;
  total: number;
  /** "25 of 27 done". */
  headline: string;
  /** "2 unticked won’t count", or null when all are ticked. */
  unticked: string | null;
  /** Nothing ticked: the workout can't be finished, only discarded. */
  noneDone: boolean;
};

/** The finish sheet's count (approved LT4 board): "1 of 11 done · 10 unticked won’t count". */
export function finishModel(log: WorkoutLogDoc): FinishModel {
  const done = completedSetCount(log);
  const open = openSetCount(log);
  const total = done + open;
  // The words count sets (an AMRAP is none); finishing and the unticked warning still count it.
  const sets = logSetCount(log);
  return {
    done,
    total,
    headline: sets.total.min > 0 ? `${sets.done} of ${sets.total.min} done` : '',
    unticked: open > 0 ? `${open} unticked won’t count` : null,
    noneDone: done === 0,
  };
}

/**
 * "Changes from the plan" on the summary, as items for describePlanChanges: exercises done instead of the planned one,
 * what was picked from each pick-one group, and exercises added for this session only. `nameOf` gives an exercise's
 * name by id (the log keeps only the planned exercise's id).
 */
export function planChanges(log: WorkoutLogDoc, nameOf: (exerciseId: string) => string | null): PlanChangeItem[] {
  const out: PlanChangeItem[] = [];
  const sections = new Map(log.sections.map((s) => [s.id, s.name]));
  for (const b of log.blocks) {
    if (b.kind === 'choice') {
      const picked = b.exercises.find((e) => e.id === b.pickedExerciseId);
      if (picked && picked.sets.some((s) => s.completedAt !== null)) {
        const where = b.sectionId ? sections.get(b.sectionId) : null;
        out.push({ kind: 'picked', name: picked.exerciseName, detail: where ?? 'Pick one' });
      }
    }
    for (const { exercise: ex } of liveExercises(b)) {
      // Added (even if swapped since): it was never in the plan, so there is nothing it was done instead of.
      if (isAddedExercise(log, ex)) {
        out.push({ kind: 'added', name: ex.exerciseName });
        continue;
      }
      if (ex.swappedFromExerciseId === null) continue;
      const planned = substitutedFrom(ex)?.exerciseName ?? nameOf(ex.swappedFromExerciseId);
      out.push({ kind: 'swapped', name: ex.exerciseName, detail: planned ?? 'the planned exercise' });
    }
  }
  return out;
}

/** True when switching this exercise to another option would clear numbers typed into its sets. */
export function hasTypedValues(ex: LogExerciseDoc): boolean {
  return ex.sets.some(
    (s) =>
      s.actualReps !== null ||
      s.actualWeightKg !== null ||
      s.actualDurationS !== null ||
      s.actualDistanceM !== null ||
      (s.actualInclinePct ?? null) !== null ||
      (s.actualLevel ?? null) !== null,
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The day of last time on the history sheet, in the phone's time zone: "Sun, Nov 29", with the year when it isn't this
 * year ("Sat, Nov 29, 2025"), so a client back after a break doesn't read an old session as recent (#93 review).
 */
export function historyDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const day = `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? day : `${day}, ${d.getFullYear()}`;
}

/** "Last time" rows for the history sheet: one line per set ("W · 20 lb × 10", "1 · 35 lb × 12"). */
export function historyLines(ex: Pick<LogExerciseDoc, 'trackingType' | 'weightPerSide'>, sets: readonly LastResultSet[], units: UnitsLike): string[] {
  let working = 0;
  return sets.map((s) => {
    const tag = s.setType === 'warmup' ? 'W' : s.setType === 'drop' ? 'D' : String((working += 1));
    const text = formatResult({ reps: s.actualReps, weightKg: s.actualWeightKg, durationS: s.actualDurationS, distanceM: s.actualDistanceM }, ex.trackingType, units, sideOpts(ex));
    return `${tag} · ${text ?? '—'}`;
  });
}

/**
 * A number typed in a box (in the box's own unit: lb or kg, mi or km, seconds) as the stored patch, or null when
 * it can't be stored (over the log's limits). Blank clears the field.
 */
export function typedPatch(field: StepField, typed: number | null, units: UnitsLike): ActualPatch | null {
  switch (field) {
    case 'weight': {
      if (typed === null) return { actualWeightKg: null };
      const kg = toKg(typed, weightUnitOf(units));
      return kg <= 1000 ? { actualWeightKg: kg } : null;
    }
    case 'reps':
      return { actualReps: typed };
    case 'duration':
      return { actualDurationS: typed };
    case 'distance': {
      if (typed === null) return { actualDistanceM: null };
      const m = toMeters(typed, distanceUnitFor(units));
      return m <= 1_000_000 ? { actualDistanceM: m } : null;
    }
    case 'incline':
      return { actualInclinePct: typed };
    case 'level':
      return { actualLevel: typed };
  }
}
