import { addDays, zonedParts } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import type { WorkoutLogDoc } from '../logs/schema';
import { isAmrap } from '../logs/amrap';
import { liveExercises } from '../logs/flow';
import { STICKERS } from './catalogue';
import type { StickerDef } from './catalogue';
import { instantMs, seededRng } from './ladder';
import { localDay } from './streak';

// Sticker set 2 (docs/superpowers/specs/2026-11-28-sticker-set-2-design.md): light animals, workout milestones, PR
// counts, logger firsts, the Sova owl and seasonal stickers. Pure rules, called by planAward only while the set is on
// (stickerSet2On). Landmarks after week 52 live in catalogue.ts (LANDMARK_JOURNEY_SET2).

// ---- 1. Light animals ---------------------------------------------------------------------------------------

/** The light animals, fewest sets first. */
export const LIGHT_ANIMALS: readonly StickerDef[] = STICKERS.filter((s) => s.tier === 'light')
  .slice()
  .sort((a, b) => (a.minSets ?? 0) - (b.minSets ?? 0));
const LIGHT_KEYS = new Set(LIGHT_ANIMALS.map((s) => s.key));

export const isLightAnimal = (key: string | null | undefined): boolean => key != null && LIGHT_KEYS.has(key);

/**
 * The light animal for a workout whose volume reaches no animal: the measure is completed sets (every finished
 * workout has at least one, so it always gets one). Same rule as the volume ladder: eligible are the animals whose
 * minSets is at most the sets; a new one at random seeded by the log id; with all owned, the one awarded longest ago
 * (fewer sets first on a tie). `history`: the ladder animals awarded before this log, oldest first.
 */
export function pickLightAnimal(completedSets: number, history: readonly string[], seed: string): StickerDef | null {
  const eligible = LIGHT_ANIMALS.filter((s) => (s.minSets ?? Infinity) <= completedSets);
  if (eligible.length === 0) return null;
  const last = new Map<string, number>();
  history.forEach((key, i) => last.set(key, i));
  const unowned = eligible.filter((s) => !last.has(s.key));
  if (unowned.length > 0) {
    const i = Math.min(unowned.length - 1, Math.floor(seededRng(`light:${seed}`)() * unowned.length));
    return unowned[i]!;
  }
  return [...eligible].sort((a, b) => (last.get(a.key) ?? 0) - (last.get(b.key) ?? 0))[0]!;
}

// ---- 2. Workout milestones ----------------------------------------------------------------------------------

const MILESTONE_STICKERS: ReadonlyMap<number, string> = new Map(
  STICKERS.filter((s) => s.kind === 'milestone' && s.requirement?.kind === 'workouts').map((s) => [
    (s.requirement as { value: number }).value,
    s.key,
  ]),
);

/**
 * The workout counts that are celebrated: 1, 10, 50 and 100; with set 2 on also its sticker counts, 5, 20, 40, 125,
 * 250 and 750. Those avoid the counts rare finds and Legends already reward (10, 25, 50; 75, 100, 150, 200, 300, 500),
 * so a workout never earns two count stickers at once and the new ones fill the gaps between.
 */
export function milestoneCount(workoutCount: number, set2: boolean): number | null {
  if (workoutCount === 1 || workoutCount === 10 || workoutCount === 50 || workoutCount === 100) return workoutCount;
  return set2 && MILESTONE_STICKERS.has(workoutCount) ? workoutCount : null;
}

/** The sticker a milestone carries with set 2 on (red fox at 5 … simurgh at 750); null otherwise or set 2 off. */
export function milestoneSticker(workoutCount: number, set2: boolean): string | null {
  return set2 ? (MILESTONE_STICKERS.get(workoutCount) ?? null) : null;
}

// ---- 3. Personal-best counts ----------------------------------------------------------------------------------

const PR_STICKERS = STICKERS.filter((s) => s.kind === 'pr' && s.requirement?.kind === 'prs').map((s) => ({
  key: s.key,
  value: (s.requirement as { value: number }).value,
}));

/**
 * The PR stickers whose count this workout crossed (before < n <= after), not owned, fewest first: Bull 1, Ram 20,
 * Golden mammoth 75, clear of the Fennec fox (5), Snowy owl (25) and the Minotaur, Griffin, Manticore (10, 50, 100).
 */
export function prStickersCrossed(before: number, after: number, owned: ReadonlySet<string>): string[] {
  return PR_STICKERS.filter((p) => before < p.value && p.value <= after && !owned.has(p.key)).map((p) => p.key);
}

// ---- 4 and 7. Firsts and the Sova owl -------------------------------------------------------------------------

/** The hour (local) from which a session counts as a night session: the Jackalope's 9 pm. */
export const NIGHT_HOUR = 21;

export type FirstFacts = { coachLogged: boolean; timeZone: string };

/** A completed drop set in an exercise being done. */
export function usedDropSet(log: WorkoutLogDoc): boolean {
  return log.blocks.some((b) =>
    liveExercises(b).some(({ exercise }) => exercise.sets.some((s) => s.setType === 'drop' && s.completedAt !== null)),
  );
}

/** A superset in which at least two exercises have a completed set (the superset was really done). An AMRAP is not one. */
export function usedSuperset(log: WorkoutLogDoc): boolean {
  return log.blocks.some(
    (b) => b.kind === 'superset' && !isAmrap(b) && b.exercises.filter((e) => e.sets.some((s) => s.completedAt !== null)).length >= 2,
  );
}

/** Started from 9 pm, local time (the client's zone). */
export function nightSession(log: Pick<WorkoutLogDoc, 'startedAt'>, timeZone: string): boolean {
  const ms = instantMs(log.startedAt);
  return !Number.isNaN(ms) && zonedParts(ms, timeZone).hour >= NIGHT_HOUR;
}

/** The firsts this workout earns, in catalogue order: each once (owned stops a repeat). */
export function firstsEarned(log: WorkoutLogDoc, facts: FirstFacts, owned: ReadonlySet<string>): string[] {
  const did: Record<string, boolean> = {
    waterfall: usedDropSet(log),
    'otter-pair': usedSuperset(log),
    'oxpecker-and-rhino': facts.coachLogged,
    sova: nightSession(log, facts.timeZone),
  };
  return STICKERS.filter((s) => s.kind === 'first' && did[s.key] === true && !owned.has(s.key)).map((s) => s.key);
}

// ---- 5. Seasonal ---------------------------------------------------------------------------------------------

/**
 * The movable dates, 2026 to 2031 (extend before 2032; a year missing has no window). Diwali is Lakshmi Puja.
 * Thanksgiving (US, 4th Thursday of November) is worked out (thanksgivingDay) and tested against these years.
 */
export const SEASON_DATES: Readonly<Record<'diwali' | 'lunarNewYear', Readonly<Record<number, IsoDate>>>> = {
  diwali: { 2026: '2026-11-08', 2027: '2027-10-29', 2028: '2028-10-17', 2029: '2029-11-05', 2030: '2030-10-26', 2031: '2031-11-14' },
  lunarNewYear: { 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-03', 2031: '2031-01-23' },
};

/** The 4th Thursday of November. */
export function thanksgivingDay(year: number): IsoDate {
  const firstDow = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 Sunday … 4 Thursday
  const day = 1 + ((4 - firstDow + 7) % 7) + 21;
  return `${year}-11-${String(day).padStart(2, '0')}`;
}

const around = (day: IsoDate | undefined, before = 3, after = 3): [IsoDate, IsoDate] | null =>
  day ? [addDays(day, -before), addDays(day, after)] : null;

/** Each seasonal sticker's window in a season year, inclusive local dates; null when that year has none. */
export const SEASONS: ReadonlyArray<{ key: string; window: (year: number) => [IsoDate, IsoDate] | null }> = [
  { key: 'new-year-fireworks', window: (y) => [`${y - 1}-12-29`, `${y}-01-04`] },
  { key: 'lunar-new-year-lantern', window: (y) => around(SEASON_DATES.lunarNewYear[y]) },
  { key: 'halloween-bat', window: (y) => [`${y}-10-25`, `${y}-10-31`] },
  { key: 'diwali-diya', window: (y) => around(SEASON_DATES.diwali[y]) },
  { key: 'thanksgiving-turkey', window: (y) => around(thanksgivingDay(y)) },
  { key: 'winter-solstice-snowman', window: (y) => [`${y}-12-18`, `${y}-12-24`] },
];

export type SeasonHit = { key: string; year: number };

/** The seasonal windows a local date falls in, with their season year (New Year week belongs to the January's). */
export function seasonsOn(day: IsoDate): SeasonHit[] {
  const year = Number(day.slice(0, 4));
  const out: SeasonHit[] = [];
  for (const s of SEASONS) {
    for (const y of [year, year + 1]) {
      const w = s.window(y);
      if (w && w[0] <= day && day <= w[1]) out.push({ key: s.key, year: y });
    }
  }
  return out;
}

/**
 * The seasonal stickers a workout earns: the windows its finish day (client's zone) falls in, except those already
 * earned that season year (`earned`: given in a stored award or waiting in the queue).
 */
export function seasonalEarned(
  log: Pick<WorkoutLogDoc, 'finishedAt'>,
  timeZone: string,
  earned: readonly SeasonHit[],
): SeasonHit[] {
  if (!log.finishedAt) return [];
  const day = localDay(new Date(instantMs(log.finishedAt)).toISOString(), timeZone);
  return seasonsOn(day).filter((h) => !earned.some((e) => e.key === h.key && e.year === h.year));
}

/**
 * Every set-2 sticker key (bonus stickers and light animals). planAward uses it to keep a waiting bonus whose sticker is
 * from set 2 (a milestone's sticker, a landmark after week 52) in the queue while the set is off.
 */
export const SET2_KEYS: ReadonlySet<string> = new Set(STICKERS.filter((s) => s.set === 2).map((s) => s.key));
