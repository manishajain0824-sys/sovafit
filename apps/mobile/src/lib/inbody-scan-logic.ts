// The client's InBody scan form and where it is opened from (You → Metrics, an InBody scan task on Today or in Tasks).
// Pure rules here, tested in inbody-scan-logic.test.ts; the fields, units and checks are the coach's (packages/shared
// scan-form), so the two forms stay the same.
import { completionFor, taskOpensScan, type ClientTask, type IsoDate, type ScanField } from '@caltracker/shared';
import type { ProgressRows } from './progress';
import { withTicks, type TickState } from './tasks-logic';

/** The task a scan saved from this task should complete: its current occurrence, or null when it is already done. */
export function scanTaskFor(task: ClientTask, ticks: TickState, day: IsoDate): { id: string; occurredOn: IsoDate | null } | null {
  if (!taskOpensScan(task)) return null;
  const add = completionFor(withTicks([task], ticks)[0], day);
  return add ? { id: task.id, occurredOn: add.occurredOn } : null;
}

/** The form's two parts: the main fields, then the ones folded under "Segmental lean" (optional). */
export function scanSections(fields: readonly ScanField[]): { main: ScanField[]; segmental: ScanField[] } {
  return { main: fields.filter((f) => f.group !== 'segmental'), segmental: fields.filter((f) => f.group === 'segmental') };
}

/** The boxes two to a row when the form is wide enough (review 5 Dec: one long column was two screens), else one. */
export function fieldRows<T>(fields: readonly T[], width: number): T[][] {
  const per = width >= PAIR_MIN_WIDTH ? 2 : 1;
  const rows: T[][] = [];
  for (let i = 0; i < fields.length; i += per) rows.push(fields.slice(i, i + per));
  return rows;
}
/** The narrowest form (points) that still takes two boxes side by side. */
export const PAIR_MIN_WIDTH = 340;

/** Splits "Skeletal muscle mass (kg)" into the name and the unit shown at the end of the box. */
export function fieldLabelParts(label: string): { name: string; unit: string } {
  const m = /^(.*) \(([^)]+)\)$/.exec(label);
  return m ? { name: m[1], unit: m[2] } : { name: label, unit: '' };
}

type Scan = ProgressRows['scans'][number];

/**
 * The newest InBody scan (a printout, or any value besides weight), whoever added it: the coach's or the client's
 * own. A weigh-in alone is not a scan.
 */
export function latestScan(scans: readonly Scan[]): Scan | null {
  return scans.find((s) => s.attachmentPath !== null || Object.keys(s.values).some((k) => k !== 'weight_kg')) ?? null;
}

/** "added by you" for the client's own scan, else "added by Luca" (or "your coach"). */
export function scanAddedBy(scan: Pick<Scan, 'source'>, coachFirst: string | null): string {
  return scan.source === 'client' ? 'added by you' : `added by ${coachFirst ?? 'your coach'}`;
}
