// Logger v2: what the coach's substitute line shows (the classic logger's SubstituteStrip, log-pages.tsx, same rules).
// Pure: components/log-v2/coach-lines.tsx only draws it.
import type { SubstituteModel } from '@/lib/log-flow-model';

export type SubstituteLine =
  /** "Machine taken? Switch to X ›": the planned exercise, a coach substitute still to choose. */
  | { kind: 'offer'; otherNames: string }
  /** "Instead of <planned>" (with "Switch" while the choice can still change). */
  | { kind: 'doing'; insteadOf: string; canSwitch: boolean };

/**
 * The line for an exercise's coach substitute, or null: none, or the choice can't change (a set ticked, or read only:
 * a coach has taken over) while the planned exercise is being done anyway.
 */
export function substituteLine(sub: SubstituteModel | null, canSwitch: boolean): SubstituteLine | null {
  if (!sub) return null;
  const open = canSwitch && !sub.locked;
  if (sub.doingInsteadOf !== null) return { kind: 'doing', insteadOf: sub.doingInsteadOf, canSwitch: open };
  return open ? { kind: 'offer', otherNames: sub.otherNames } : null;
}
