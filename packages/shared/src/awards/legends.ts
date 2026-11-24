import { diffDays, zonedParts } from '../dates/dates';
import type { WorkoutLogDoc } from '../logs/schema';
import { STICKERS } from './catalogue';
import type { LegendRequirement, StickerDef } from './catalogue';
import { instantMs, isQualifying, seededRng } from './ladder';
import type { PersonalRecord } from './prs';
import type { ClientStats } from './rare';
import { localDay } from './streak';

// Legends (docs/design/collection.md §6): the gold tier, earned by big milestones. Like rare finds, the client's
// whole history counts (a client with 100 workouts gets the Dragon on their next award) and owning one is what stops
// a repeat. The two luck Legends are the exception: each qualifying workout gets its own seeded chance.

export const LEGENDS: readonly StickerDef[] = STICKERS.filter((s) => s.kind === 'legend');

/** The history counts the special Legends need, over the client's completed logs up to and including this one. */
export type LegendStats = {
  /** Qualifying workouts that came after at least 14 whole days with no completed workout (never the first). */
  comebacks: number;
  /** The most qualifying workouts in any one winter (December to February, local time). */
  bestWinter: number;
  /** Qualifying workouts started before 7 am local time. */
  early: number;
  /** Qualifying workouts started from 9 pm local time. */
  late: number;
  /** The most different exercises that set a personal best in one workout. */
  bestPrExercises: number;
};

export const NO_LEGEND_STATS: LegendStats = { comebacks: 0, bestWinter: 0, early: 0, late: 0, bestPrExercises: 0 };

const COMEBACK_DAYS = 14;
const EARLY_HOUR = 7;
const LATE_HOUR = 21;

/** "2026-27" for December 2026 to February 2027; null outside winter. */
function winterOf(day: string): string | null {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  if (month === 12) return `${year}-${year + 1}`;
  if (month <= 2) return `${year - 1}-${year}`;
  return null;
}

/**
 * The LegendStats of these logs (only completed ones count, in finish order, like the other stats). `prs` is the
 * personal bests each log set (replayRecords), for the Chimera.
 */
export function legendStatsAt(
  logs: readonly WorkoutLogDoc[],
  timeZone: string,
  prs: ReadonlyMap<string, readonly PersonalRecord[]>,
): LegendStats {
  const done = logs
    .filter((l) => l.status === 'completed' && l.finishedAt !== null)
    .slice()
    .sort((a, b) => instantMs(a.finishedAt as string) - instantMs(b.finishedAt as string) || a.id.localeCompare(b.id));
  const out = { ...NO_LEGEND_STATS };
  const winters = new Map<string, number>();
  let lastDay: string | null = null;
  for (const l of done) {
    const day = localDay(new Date(instantMs(l.finishedAt as string)).toISOString(), timeZone);
    // "At least 14 whole days with none": last one on the 1st, back on the 16th or later.
    const qualifying = isQualifying(l);
    if (lastDay !== null && diffDays(lastDay, day) > COMEBACK_DAYS && qualifying) out.comebacks += 1;
    lastDay = day;

    // The Yeti, Baku and Jackalope count qualifying workouts only (5+ completed sets, like the Phoenix), so a
    // one-set workout at 6:59 am can't earn the Baku (review, 2026-11-24).
    if (qualifying) {
      const winter = winterOf(day);
      if (winter) {
        const n = (winters.get(winter) ?? 0) + 1;
        winters.set(winter, n);
        out.bestWinter = Math.max(out.bestWinter, n);
      }

      const startMs = instantMs(l.startedAt);
      if (!Number.isNaN(startMs)) {
        const hour = zonedParts(startMs, timeZone).hour;
        if (hour < EARLY_HOUR) out.early += 1;
        if (hour >= LATE_HOUR) out.late += 1;
      }
    }

    const exercises = new Set((prs.get(l.id) ?? []).map((p) => p.exerciseId)).size;
    out.bestPrExercises = Math.max(out.bestPrExercises, exercises);
  }
  return out;
}

/** Whether a (non-luck) requirement is met by these stats. */
export function legendMet(req: LegendRequirement, s: ClientStats, l: LegendStats): boolean {
  switch (req.kind) {
    case 'workouts':
      return s.workouts >= req.value;
    case 'streak':
      return Math.max(s.streak, s.bestStreak) >= req.value;
    case 'prs':
      return s.prCount >= req.value;
    case 'volume':
      return s.lifetimeVolumeKg >= req.value;
    case 'comeback':
      return l.comebacks >= 1;
    case 'winter':
      return l.bestWinter >= req.value;
    case 'early':
      return l.early >= req.value;
    case 'late':
      return l.late >= req.value;
    case 'prsInOneWorkout':
      return l.bestPrExercises >= req.value;
    case 'luck':
      return false;
  }
}

/**
 * A luck Legend's chance for one workout: the same answer for the same log id every time (seeded, never
 * Math.random), so a retry or a recompute can't roll again, and the phone and the server agree.
 */
export function luckHit(key: string, oneIn: number, logId: string): boolean {
  return seededRng(`legend:${key}:${logId}`)() < 1 / oneIn;
}

/**
 * The Legends a workout earns, in catalogue order: every one the client now qualifies for and does not own, plus a
 * luck Legend whose chance hit on this workout (qualifying workouts only).
 */
export function newLegends(
  stats: ClientStats,
  legend: LegendStats,
  owned: ReadonlySet<string>,
  log: WorkoutLogDoc,
): StickerDef[] {
  const qualifying = isQualifying(log);
  return LEGENDS.filter((s) => {
    const req = s.requirement;
    if (!req || owned.has(s.key)) return false;
    if (req.kind === 'luck') return qualifying && luckHit(s.key, req.oneIn, log.id);
    return legendMet(req, stats, legend);
  });
}

/** How far the client is towards a Legend, for the Zoo book ("you're at 7"); null when there's no count to show. */
export function legendProgress(req: LegendRequirement, s: ClientStats, l: LegendStats): number | null {
  switch (req.kind) {
    case 'workouts':
      return s.workouts;
    case 'streak':
      return Math.max(s.streak, s.bestStreak);
    case 'prs':
      return s.prCount;
    case 'volume':
      return s.lifetimeVolumeKg;
    case 'winter':
      return l.bestWinter;
    case 'early':
      return l.early;
    case 'late':
      return l.late;
    case 'prsInOneWorkout':
      return l.bestPrExercises;
    case 'comeback':
    case 'luck':
      return null;
  }
}
