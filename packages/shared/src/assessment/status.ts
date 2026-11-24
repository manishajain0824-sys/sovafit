import { addDays, diffDays } from '../dates/dates';
import { RETEST_INTERVAL_DAYS, SLOT_LABELS, cycleView, type CycleSummary } from './cycle';
import type { AssessmentSlot } from './types';

/**
 * Where a client is with their assessments (Assessments › Clients, AS2; Home › Needs attention, AS6), worked out from
 * the same cycles as the client page's card (cycleView), so the two never disagree.
 */
export type AssessmentStatus =
  /** No Initial yet (or the newest cycle has none). */
  | { kind: 'initial_not_done' }
  /** A draft: Resume. */
  | { kind: 'in_progress'; slot: AssessmentSlot; assessmentId: string; startedOn: string }
  /** Retest 1 is due today or overdue (28 days after the Initial). */
  | { kind: 'due'; slot: AssessmentSlot; dueOn: string; initialOn: string }
  /** Retest 1 later: in `days` days. */
  | { kind: 'coming_up'; slot: AssessmentSlot; dueOn: string; days: number; initialOn: string }
  /** Nothing due: the newest done one (Retest 1 or 2). */
  | { kind: 'done'; slot: AssessmentSlot; on: string };

export type AssessmentStatusKind = AssessmentStatus['kind'];

/** What "Start" does for a client: resume their draft, or start their next slot (a new cycle after Retest 2). */
export type NextAssessment = { kind: 'resume'; assessmentId: string; slot: AssessmentSlot } | { kind: 'start'; slot: AssessmentSlot; newCycle: boolean };

export function assessmentStatus(cycles: readonly CycleSummary[], today: string): AssessmentStatus {
  const view = cycleView(cycles);
  const draft = view.slots.find((s) => s.state === 'draft');
  if (draft && draft.state === 'draft') return { kind: 'in_progress', slot: draft.slot, assessmentId: draft.assessment.id, startedOn: draft.assessment.assessedOn };
  const [initial, retest1, retest2] = view.slots;
  if (!initial || initial.state !== 'done') return { kind: 'initial_not_done' };
  if (retest1?.state === 'due') {
    const dueOn = retest1.dueOn ?? addDays(initial.assessment.assessedOn, RETEST_INTERVAL_DAYS);
    const days = diffDays(today, dueOn);
    return days <= 0
      ? { kind: 'due', slot: 'retest_1', dueOn, initialOn: initial.assessment.assessedOn }
      : { kind: 'coming_up', slot: 'retest_1', dueOn, days, initialOn: initial.assessment.assessedOn };
  }
  const last = retest2?.state === 'done' ? retest2 : retest1;
  return last && last.state === 'done' ? { kind: 'done', slot: last.slot, on: last.assessment.assessedOn } : { kind: 'initial_not_done' };
}

export function nextAssessment(cycles: readonly CycleSummary[]): NextAssessment {
  const view = cycleView(cycles);
  const draft = view.slots.find((s) => s.state === 'draft');
  if (draft && draft.state === 'draft') return { kind: 'resume', assessmentId: draft.assessment.id, slot: draft.slot };
  const open = view.slots.find((s) => s.state === 'due' || s.state === 'optional');
  if (open) return { kind: 'start', slot: open.slot, newCycle: view.current === null };
  return { kind: 'start', slot: 'initial', newCycle: true };
}

/** The status chip's words: "Initial not done", "Retest 1 due", "Initial in progress", "Retest 1 in 6 days", "✓ Retest 1 done". */
export function assessmentStatusLabel(s: AssessmentStatus): string {
  switch (s.kind) {
    case 'initial_not_done':
      return 'Initial not done';
    case 'in_progress':
      return `${SLOT_LABELS[s.slot]} in progress`;
    case 'due':
      return `${SLOT_LABELS[s.slot]} due`;
    case 'coming_up':
      return `${SLOT_LABELS[s.slot]} in ${s.days} ${s.days === 1 ? 'day' : 'days'}`;
    case 'done':
      return `✓ ${SLOT_LABELS[s.slot]} done`;
  }
}

const RANK: Record<AssessmentStatusKind, number> = { initial_not_done: 0, due: 1, in_progress: 2, coming_up: 3, done: 4 };

/** "Sorted by what needs doing" (AS2 note 2): Initial not done → Retest due → in progress → coming up (soonest first) → done. */
export function compareAssessmentNeed(a: AssessmentStatus, b: AssessmentStatus): number {
  const r = RANK[a.kind] - RANK[b.kind];
  if (r !== 0) return r;
  if (a.kind === 'coming_up' && b.kind === 'coming_up') return a.days - b.days;
  if (a.kind === 'due' && b.kind === 'due') return a.dueOn.localeCompare(b.dueOn);
  return 0;
}

/** True when the status asks for something now (the Clients tab's count, AS2 note 2). */
export const assessmentNeedsSomething = (s: AssessmentStatus): boolean => s.kind === 'initial_not_done' || s.kind === 'due' || s.kind === 'in_progress';

/** Home › Needs attention (AS6) flags "Initial not done" once a client has had this many days to get one. */
export const INITIAL_GRACE_DAYS = 3;

/** "1 saved assessment and 1 saved form", for the invite hint (QN11, AS5): null when there is nothing. */
export function savedItemsPhrase(assessments: number, forms: number): string | null {
  const parts = [
    assessments > 0 ? `${assessments} saved ${assessments === 1 ? 'assessment' : 'assessments'}` : null,
    forms > 0 ? `${forms} saved ${forms === 1 ? 'form' : 'forms'}` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' and ') : null;
}
