// How a finished workout differed from its plan, as a short scannable list (head coach feedback, 8 Dec 2026): a count
// per kind ("Swapped 1 · Added 6") over one line per change ("Skipped Hip CARS"). The phone's summary and the coach's
// workout page both describe changes with describePlanChanges, so they always word them alike; each reads its changes
// from what it has (the phone from the log itself, the website from planChanges against the plan).
import type { PlanChanges } from './workout-picker';

export type PlanChangeKind = 'swapped' | 'added' | 'skipped' | 'partial' | 'picked';

/**
 * One change. `name` is the exercise as done (or planned, for skipped). `detail`: the planned exercise for a swap,
 * "2 of 3 sets" for a part-done one, the group or section for a pick.
 */
export type PlanChangeItem = { kind: PlanChangeKind; name: string; detail?: string | null };

export type DescribedChange = {
  kind: PlanChangeKind;
  /** "Swapped", "Added", "Skipped", "Part done", "Picked". */
  verb: string;
  /** What changed, without the verb: "Push-up for Dumbbell Bench Press", "Leg Extension · 2 of 3 sets". */
  text: string;
  /** verb + text, for one plain line ("Skipped Hip CARS"). */
  line: string;
};

export type PlanChangeDescription = {
  /** "Swapped 1 · Added 6 · Skipped 1"; empty when nothing changed. */
  headline: string;
  /** Grouped by kind in the headline's order, each kind in its own order. */
  items: DescribedChange[];
  count: number;
};

const ORDER: PlanChangeKind[] = ['swapped', 'added', 'skipped', 'partial', 'picked'];
const VERB: Record<PlanChangeKind, string> = {
  swapped: 'Swapped',
  added: 'Added',
  skipped: 'Skipped',
  partial: 'Part done',
  picked: 'Picked',
};

function textOf(item: PlanChangeItem): string {
  const detail = item.detail?.trim();
  if (!detail) return item.name;
  return item.kind === 'swapped' ? `${item.name} for ${detail}` : `${item.name} · ${detail}`;
}

/** The headline counts and the list, from changes in any order. */
export function describePlanChanges(changes: readonly PlanChangeItem[]): PlanChangeDescription {
  const items: DescribedChange[] = [];
  const counts: string[] = [];
  for (const kind of ORDER) {
    const ofKind = changes.filter((c) => c.kind === kind);
    if (ofKind.length === 0) continue;
    counts.push(`${VERB[kind]} ${ofKind.length}`);
    for (const c of ofKind) {
      const text = textOf(c);
      items.push({ kind, verb: VERB[kind], text, line: `${VERB[kind]} ${text}` });
    }
  }
  return { headline: counts.join(' · '), items, count: items.length };
}

/** A tag's words: the one change ("Skipped Hip CARS"), or the first and how many more; null when nothing changed. */
export function planChangeChip(d: PlanChangeDescription): string | null {
  const first = d.items[0];
  if (!first) return null;
  return d.count === 1 ? first.line : `${first.line} · +${d.count - 1} more`;
}

/** A plan comparison (planChanges) as items: swaps, then added, then planned exercises not done (skipped). */
export function planChangeItems(c: PlanChanges): PlanChangeItem[] {
  return [
    ...c.swaps.map((s): PlanChangeItem => ({ kind: 'swapped', name: s.done, detail: s.planned })),
    ...c.addedNames.map((name): PlanChangeItem => ({ kind: 'added', name })),
    ...c.removedNames.map((name): PlanChangeItem => ({ kind: 'skipped', name })),
  ];
}
