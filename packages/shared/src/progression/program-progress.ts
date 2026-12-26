import { addDays, diffDays, localDateOf } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import type { WorkoutLogDoc } from '../logs/schema';
import { doneBeforeSwapSetIds } from '../logs/swap-weight';
import { setLiftedKg } from '../logs/volume';
import { formatWeight, fromKg, groupThousands } from '../units/units';
import type { Units } from '../units/units';

/**
 * Program progression (coach web, client Overview card + full page): where a client is in their running program and
 * how each week compares with week 1. All of it comes from the program assignment (start date, length) and the
 * logged sets; nothing is stored. Weeks are 7 days counted from the start date, week 1 first.
 */

/** The part of a program assignment progression needs. */
export type ProgramRun = { programName: string; startDate: IsoDate; weeks: number; endDate: IsoDate | null; cancelledOn: IsoDate | null };

/** The last day of the run: its end date, else the start plus whole weeks. */
export function runEndDate(run: Pick<ProgramRun, 'startDate' | 'weeks' | 'endDate'>): IsoDate {
  return run.endDate ?? addDays(run.startDate, run.weeks * 7 - 1);
}

/**
 * The assignment running today: started, not past its end, not cancelled from a day that has come. The newest start
 * wins when two overlap. Null when none is running.
 */
export function pickProgramRun(runs: readonly ProgramRun[], today: IsoDate): ProgramRun | null {
  const live = runs.filter((r) => r.weeks > 0 && r.startDate <= today && runEndDate(r) >= today && (r.cancelledOn === null || r.cancelledOn > today));
  return live.sort((a, b) => (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0))[0] ?? null;
}

/** The program week a day falls in: 1-based, 0 before the start, past `weeks` after the run. */
export function programWeekOf(run: Pick<ProgramRun, 'startDate'>, day: IsoDate): number {
  const days = diffDays(run.startDate, day);
  return days < 0 ? 0 : Math.floor(days / 7) + 1;
}

export type ProgramPosition = {
  /** The current week, clamped to 1..weeks. */
  week: number;
  weeks: number;
  /** Weeks counted so far, the current one included (the mock: week 2 of 12 reads "2 / 12 weeks, 17% complete"). */
  weeksDone: number;
  /** 0-100, whole number. */
  percent: number;
};

export function programPosition(run: Pick<ProgramRun, 'startDate' | 'weeks'>, today: IsoDate): ProgramPosition {
  const week = Math.min(Math.max(programWeekOf(run, today), 1), run.weeks);
  return { week, weeks: run.weeks, weeksDone: week, percent: Math.round((week / run.weeks) * 100) };
}

/**
 * The average effort (RPE, 1-10) of a set of logs. The app logs no RPE yet (a separate queued feature), so this is null
 * until a source exists; the Avg Intensity card and takeaway then light up with no layout change.
 */
export function averageRpe(logs: readonly WorkoutLogDoc[]): number | null {
  void logs;
  return null;
}

export type WeekTotals = { week: number; volumeKg: number; sets: number; workouts: number; rpe: number | null };

export type ExerciseWeek = { week: number; weightKg: number; reps: number };
export type ExerciseSeries = { exerciseId: string; name: string; weeks: ExerciseWeek[] };

export type ProgramWeeks = { totals: WeekTotals[]; exercises: ExerciseSeries[] };

/**
 * Per program week: total weight lifted (the one shared rule, logs/volume), ticked sets and finished workouts, and per
 * exercise the week's top set (the heaviest ticked non-warm-up set, with its reps; not one done on another exercise
 * before a swap). Logs outside the run's weeks are ignored; a log counts on the day it finished in the client's time zone.
 */
export function programWeeks(run: Pick<ProgramRun, 'startDate' | 'weeks'>, logs: readonly WorkoutLogDoc[], timeZone: string): ProgramWeeks {
  const totals: WeekTotals[] = Array.from({ length: run.weeks }, (_, i) => ({ week: i + 1, volumeKg: 0, sets: 0, workouts: 0, rpe: null }));
  const byWeek = new Map<number, WorkoutLogDoc[]>();
  const names = new Map<string, string>();
  const top = new Map<string, Map<number, ExerciseWeek>>();
  for (const log of logs) {
    if (log.status !== 'completed' || log.finishedAt === null) continue;
    const week = programWeekOf(run, localDateOf(log.finishedAt, timeZone));
    if (week < 1 || week > run.weeks) continue;
    const t = totals[week - 1]!;
    t.workouts += 1;
    byWeek.set(week, [...(byWeek.get(week) ?? []), log]);
    for (const ex of log.blocks.flatMap((b) => b.exercises)) {
      const other = doneBeforeSwapSetIds(ex);
      for (const s of ex.sets) {
        if (s.completedAt === null) continue;
        t.sets += 1;
        t.volumeKg += setLiftedKg(ex, s);
        if (s.setType === 'warmup' || other.has(s.id) || !s.actualWeightKg || !s.actualReps) continue;
        names.set(ex.exerciseId, ex.exerciseName);
        const weeksOf = top.get(ex.exerciseId) ?? new Map<number, ExerciseWeek>();
        const best = weeksOf.get(week);
        if (!best || s.actualWeightKg > best.weightKg || (s.actualWeightKg === best.weightKg && s.actualReps > best.reps)) {
          weeksOf.set(week, { week, weightKg: s.actualWeightKg, reps: s.actualReps });
        }
        top.set(ex.exerciseId, weeksOf);
      }
    }
  }
  for (const [week, weekLogs] of byWeek) totals[week - 1]!.rpe = averageRpe(weekLogs);
  const exercises = [...top].map(([exerciseId, w]) => ({ exerciseId, name: names.get(exerciseId) ?? '', weeks: [...w.values()].sort((a, b) => a.week - b.week) }));
  // The exercise trained in the most weeks first (then by name): the chart opens on the lift with the longest story.
  exercises.sort((a, b) => b.weeks.length - a.weeks.length || a.name.localeCompare(b.name));
  return { totals, exercises };
}

export type DeltaTone = 'up' | 'down' | 'same';
export type Delta = { tone: DeltaTone; text: string };

function percentDelta(now: number, base: number): Delta | null {
  if (base <= 0) return null;
  const pct = Math.round(((now - base) / base) * 100);
  return pct === 0 ? { tone: 'same', text: '0%' } : { tone: pct > 0 ? 'up' : 'down', text: `${pct > 0 ? '↑ +' : '↓ −'}${Math.abs(pct)}%` };
}

function rpeDelta(now: number, base: number): Delta {
  const d = Math.round((now - base) * 10) / 10;
  return d === 0 ? { tone: 'same', text: '0.0' } : { tone: d > 0 ? 'up' : 'down', text: `${d > 0 ? '↑ +' : '↓ −'}${Math.abs(d).toFixed(1)}` };
}

export type StatCard = { label: string; value: string; delta: Delta | null; versus: string };

/**
 * The three stat cards for `week` against week 1. No week-1 numbers (or week 1 itself) means no delta; the RPE card
 * is a dash with "No RPE logged yet" until averageRpe has a source.
 */
export function programStatCards(totals: readonly WeekTotals[], week: number, units: Units): StatCard[] {
  const now = totals[week - 1];
  const base = totals[0];
  const compare = week > 1 && base !== undefined;
  const lifted = (kg: number) => `${groupThousands(String(Math.round(fromKg(kg, units))))} ${units}`;
  const versus = (has: boolean, text: string) => (compare && has ? `vs. Week 1 (${text})` : '');
  const volume: StatCard = {
    label: 'Total Volume',
    value: now && now.volumeKg > 0 ? lifted(now.volumeKg) : '—',
    delta: compare && now && base ? percentDelta(now.volumeKg, base.volumeKg) : null,
    versus: base ? versus(base.volumeKg > 0, lifted(base.volumeKg)) : '',
  };
  const sets: StatCard = {
    label: 'Total Sets',
    value: now && now.sets > 0 ? String(now.sets) : '—',
    delta: compare && now && base ? percentDelta(now.sets, base.sets) : null,
    versus: base ? versus(base.sets > 0, String(base.sets)) : '',
  };
  const rpe: StatCard =
    now?.rpe != null
      ? {
          label: 'Avg. Intensity (RPE)',
          value: `${now.rpe.toFixed(1)} / 10`,
          delta: compare && base?.rpe != null ? rpeDelta(now.rpe, base.rpe) : null,
          versus: compare && base?.rpe != null ? `vs. Week 1 (${base.rpe.toFixed(1)})` : '',
        }
      : { label: 'Avg. Intensity (RPE)', value: '—', delta: null, versus: 'No RPE logged yet' };
  return [volume, sets, rpe];
}

/** Whole-number display of an exercise week's weight ("230 lb"). */
export function weekWeightText(weightKg: number, units: Units): string {
  return formatWeight(weightKg, units);
}

export type Takeaway = { text: string; muted?: true };

/**
 * Up to three plain-words takeaways: the lift that moved most from its first logged week to its latest, the volume
 * change against week 1, and intensity (or that no RPE is logged yet).
 */
export function programTakeaways(pw: ProgramWeeks, week: number, units: Units): Takeaway[] {
  const out: Takeaway[] = [];
  const lead = pw.exercises
    .filter((e) => e.weeks.length >= 2)
    .map((e) => {
      const first = e.weeks[0]!;
      const last = e.weeks[e.weeks.length - 1]!;
      return { e, first, last, gain: fromKg(last.weightKg, units) - fromKg(first.weightKg, units) };
    })
    .sort((a, b) => b.gain - a.gain)[0];
  if (lead) {
    const dw = Math.round(fromKg(lead.last.weightKg, units) - fromKg(lead.first.weightKg, units));
    const dr = lead.last.reps - lead.first.reps;
    const part = (n: number, unit: string) => `${n > 0 ? '+' : '−'}${Math.abs(n)} ${unit}`;
    const bits = [dw !== 0 ? part(dw, units) : null, dr !== 0 ? part(dr, Math.abs(dr) === 1 ? 'rep' : 'reps') : null].filter((x) => x !== null);
    out.push({ text: bits.length > 0 ? `${lead.e.name}: ${bits.join(' and ')}.` : `${lead.e.name}: holding steady.` });
  }
  const vol = programStatCards(pw.totals, week, units)[0]!.delta;
  if (vol) out.push({ text: vol.tone === 'same' ? 'Overall training volume is level with week 1.' : `Overall training volume ${vol.tone === 'up' ? 'up' : 'down'} ${vol.text.replace(/[^0-9]/g, '')}%.` });
  const rpe = pw.totals[week - 1]?.rpe;
  const rpe1 = pw.totals[0]?.rpe;
  if (rpe != null && rpe1 != null && week > 1) {
    const d = Math.round((rpe - rpe1) * 10) / 10;
    out.push({ text: d === 0 ? 'Intensity is level with week 1.' : `Intensity ${d > 0 ? 'higher' : 'lower'} (${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} RPE).` });
  } else {
    out.push({ text: 'No RPE logged yet, so intensity is not tracked.', muted: true });
  }
  return out;
}

/** The "Next Up" card: the week after `week`, or the close of the program. */
export function nextUp(week: number, weeks: number): { title: string; body: string } {
  if (week >= weeks) return { title: 'Final week', body: 'Finish strong, then review the whole program with the client.' };
  return { title: `Week ${week + 1}`, body: 'Continue progressive overload on main lifts and maintain rep quality.' };
}
