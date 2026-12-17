import { addDays, formatWeight, localDateOf, type PrKind, type Units } from '@caltracker/shared';

// "Recent activity" on the redesigned Home: the newest few of finished workouts, PRs, assessments saved and forms
// returned. A PR line shows the new value only (the previous best is not stored).

export type ActivityKind = 'workout' | 'pr' | 'assessment' | 'form';
export type ActivityItem = { key: string; kind: ActivityKind; text: string; when: string; at: string; href: string };
export type ActivityPr = { clientId: string; logId: string; exerciseId: string; kind: PrKind; valueKg: number; reps: number | null; achievedAt: string };
export type ActivityInput = {
  clients: readonly { id: string; firstName: string; lastName: string }[];
  units: Units;
  workouts: readonly { logId: string; clientId: string; name: string; finishedAt: string }[];
  prs: readonly ActivityPr[];
  exerciseNames: ReadonlyMap<string, string>;
  assessments: readonly { clientId: string; slot: string; finishedAt: string }[];
  forms: readonly { clientId: string; name: string; submittedAt: string }[];
  nowMs: number;
  timeZone: string;
  limit?: number;
};

export const ACTIVITY_SHOWN = 5;
const SLOT: Record<string, string> = { initial: 'Initial', retest_1: 'Retest 1', retest_2: 'Retest 2' };
const KIND_RANK: Record<PrKind, number> = { heaviest: 0, reps_at_weight: 1, e1rm: 2 };

/** "Just now", "25 minutes ago", "2 hours ago" today; "Yesterday"; else "28 Nov" (days in the coach's time zone). */
export function timeAgo(at: string, nowMs: number, timeZone: string): string {
  const mins = Math.floor((nowMs - Date.parse(at)) / 60_000);
  const day = localDateOf(at, timeZone);
  const today = localDateOf(new Date(nowMs).toISOString(), timeZone);
  if (day === today) return mins < 1 ? 'Just now' : mins < 60 ? `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago` : `${Math.floor(mins / 60)} ${mins < 120 ? 'hour' : 'hours'} ago`;
  // The calendar day before (not 24 hours back, which misses on a 23- or 25-hour day when the clocks change).
  const yesterday = addDays(today, -1);
  if (day === yesterday) return 'Yesterday';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
}

/** A PR's new value: "100 kg", "8 reps at 80 kg", "est. 1RM 110 kg". */
export function prValue(p: Pick<ActivityPr, 'kind' | 'valueKg' | 'reps'>, units: Units): string {
  const w = formatWeight(p.valueKg, units);
  if (p.kind === 'e1rm') return `est. 1RM ${w}`;
  if (p.kind === 'reps_at_weight' && p.reps) return `${p.reps} reps at ${w}`;
  return w;
}

export function recentActivity(input: ActivityInput): ActivityItem[] {
  const names = new Map(input.clients.map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim() || 'Client']));
  const items: Omit<ActivityItem, 'when'>[] = [];
  for (const w of input.workouts) {
    const who = names.get(w.clientId);
    if (who) items.push({ key: `w-${w.logId}`, kind: 'workout', text: `${who} finished ${w.name}`, at: w.finishedAt, href: `/clients/${w.clientId}/logs/${w.logId}` });
  }
  // One line per lift: the heaviest record when the lift broke several.
  const lifts = new Map<string, ActivityPr>();
  for (const p of input.prs) {
    const key = `${p.clientId}|${p.logId}|${p.exerciseId}`;
    const seen = lifts.get(key);
    if (!seen || KIND_RANK[p.kind] < KIND_RANK[seen.kind]) lifts.set(key, p);
  }
  for (const [key, p] of lifts) {
    const who = names.get(p.clientId);
    if (!who) continue;
    const exercise = input.exerciseNames.get(p.exerciseId) ?? 'Exercise';
    items.push({ key: `p-${key}`, kind: 'pr', text: `${who} set a PR: ${exercise} ${prValue(p, input.units)}`, at: p.achievedAt, href: `/clients/${p.clientId}/logs/${p.logId}` });
  }
  for (const a of input.assessments) {
    const who = names.get(a.clientId);
    if (who) items.push({ key: `a-${a.clientId}-${a.finishedAt}`, kind: 'assessment', text: `${who}’s ${SLOT[a.slot] ?? 'An'} assessment saved`, at: a.finishedAt, href: `/clients/${a.clientId}/assessments` });
  }
  for (const f of input.forms) {
    const who = names.get(f.clientId);
    if (who) items.push({ key: `f-${f.clientId}-${f.submittedAt}`, kind: 'form', text: `${who} returned ${f.name}`, at: f.submittedAt, href: `/clients/${f.clientId}/forms` });
  }
  return items
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, input.limit ?? ACTIVITY_SHOWN)
    .map((i) => ({ ...i, when: timeAgo(i.at, input.nowMs, input.timeZone) }));
}
