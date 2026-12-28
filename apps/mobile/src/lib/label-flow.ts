// "Photograph the label": what happens after a photo is read (pure, so it is tested without a camera or a renderer).
// The numbers come from the shared label rules (readLabel); nothing here reads, changes or invents a number.
import { emptyCustomFoodForm, groupThousands, type CustomFoodField, type CustomFoodForm, type LabelNutrient, type LabelReading, type PerUnit } from '@caltracker/shared';

/** The label rules' names in the form's order. */
const ORDER: readonly LabelNutrient[] = ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'added', 'fibre', 'sat', 'sodium'];
const MAIN: readonly LabelNutrient[] = ['kcal', 'protein', 'carbs', 'fat'];
/** A photo without one of these is probably one side of a label printed on two ("Part of the label is missing"). */
const EXPECTED: readonly LabelNutrient[] = [...MAIN, 'sodium'];
const FIELD = { kcal: 'kcal', protein: 'protein', carbs: 'carbs', fat: 'fat', sugar: 'sugar', added: 'addedSugar', fibre: 'fiber', sat: 'satFat', sodium: 'sodium' } as const satisfies Record<LabelNutrient, CustomFoodField>;
const WORD: Record<LabelNutrient, string> = { kcal: 'calories', protein: 'protein', carbs: 'carbs', fat: 'fat', sugar: 'total sugars', added: 'added sugars', fibre: 'fiber', sat: 'saturated fat', sodium: 'sodium' };
const inOrder = (names: Iterable<LabelNutrient>): LabelNutrient[] => {
  const s = new Set(names);
  return ORDER.filter((k) => s.has(k));
};

/** What one or two photos gave, kept only in memory until the form opens. */
export interface LabelDraft {
  vals: Partial<Record<LabelNutrient, number>>;
  /** The amount the numbers are for (100, or a serving's size); null = not read. */
  basis: number | null;
  basisCheck: boolean;
  unit: PerUnit;
  /** The kJ number the calories were worked out from, if they were. */
  kj: number | null;
  /** The label says its numbers are for the food as prepared. */
  prepared: boolean;
  /** The rules could not tell which of two columns is for 100 g: ask the person. */
  guessed: boolean;
  /** Numbers the rules were not sure of (their box is filled). */
  unsure: LabelNutrient[];
  /** Printed on the label, but not read. */
  unclear: LabelNutrient[];
  /** Printed as "less than" ("<0.5 g"): left empty. */
  low: LabelNutrient[];
  /** Of the numbers every label has (and sodium): not found on the photo at all. */
  missing: LabelNutrient[];
  /** The two photos read different numbers: left empty. */
  differ: LabelNutrient[];
  /** Every box that gets the "Check" tag, in the form's order. */
  check: LabelNutrient[];
}

function withCheck(d: Omit<LabelDraft, 'check'>): LabelDraft {
  const check = inOrder([...d.unsure, ...d.unclear, ...d.low, ...d.differ, ...d.missing.filter((k) => MAIN.includes(k)), ...(d.kj !== null ? (['kcal'] as const) : [])]);
  return { ...d, check };
}

/** One photo's reading, sorted into read / unsure / unclear / missing. */
export function draftFrom(r: LabelReading): LabelDraft {
  const has = (k: LabelNutrient) => r.vals[k] !== undefined;
  const low = inOrder(r.low.filter((k) => !has(k)));
  const unclear = inOrder(r.named.filter((k) => !has(k) && !low.includes(k)));
  return withCheck({
    vals: { ...r.vals },
    basis: r.basis,
    basisCheck: r.basis === null || r.basisCheck,
    unit: r.unit,
    kj: has('kcal') ? r.kj : null,
    prepared: r.flags.includes('prepared'),
    guessed: r.flags.includes('column guessed'),
    unsure: inOrder(r.check.filter(has)),
    unclear,
    low,
    missing: EXPECTED.filter((k) => !has(k) && !low.includes(k) && !unclear.includes(k)),
    differ: [],
  });
}

/**
 * "Add another photo": the second photo only fills boxes the first left empty. Where both read a number and they
 * differ, the box is left empty and marked. A second photo for another amount (30 g beside 100 g) fills nothing, and
 * the amount itself is left empty and marked.
 * Numbers from a photo with no amount, used with the other photo's amount, are marked: they may be for another amount.
 */
export function mergeDrafts(a: LabelDraft, b: LabelDraft): LabelDraft {
  const clash = a.basis !== null && b.basis !== null && (a.basis !== b.basis || a.unit !== b.unit);
  const vals: LabelDraft['vals'] = { ...a.vals };
  const differ = new Set(a.differ);
  const unsure = new Set(a.unsure);
  let kj = a.kj;
  // The first photo had no amount and the second names one: the first photo's numbers may be for another amount.
  if (!clash && a.basis === null && b.basis !== null) for (const k of ORDER) if (a.vals[k] !== undefined) unsure.add(k);
  if (!clash) {
    for (const k of ORDER) {
      const x = a.vals[k];
      const y = b.vals[k];
      if (y === undefined || differ.has(k)) continue;
      if (x === undefined) {
        vals[k] = y;
        // A number from a photo whose amount was not read may be for another amount: marked.
        if (b.unsure.includes(k) || (b.basis === null && a.basis !== null)) unsure.add(k);
        if (k === 'kcal') kj = b.kj;
      } else if (x !== y) {
        delete vals[k];
        differ.add(k);
        unsure.delete(k);
        if (k === 'kcal') kj = null;
      }
    }
  }
  const has = (k: LabelNutrient) => vals[k] !== undefined;
  const open = (k: LabelNutrient) => !has(k) && !differ.has(k);
  const low = inOrder([...a.low, ...(clash ? [] : b.low)].filter(open));
  const unclear = inOrder([...a.unclear, ...(clash ? [] : b.unclear)].filter((k) => open(k) && !low.includes(k)));
  return withCheck({
    vals,
    basis: clash ? null : (a.basis ?? b.basis),
    basisCheck: clash || (a.basis !== null ? a.basisCheck : true),
    unit: a.basis === null && b.basis !== null && !clash ? b.unit : a.unit,
    kj: has('kcal') ? kj : null,
    prepared: a.prepared || b.prepared,
    guessed: false,
    unsure: inOrder([...unsure].filter(has)),
    unclear,
    low,
    missing: EXPECTED.filter((k) => open(k) && !low.includes(k) && !unclear.includes(k)),
    differ: inOrder(differ),
  });
}

export type LabelOutcome = { kind: 'form' } | { kind: 'unreadable' } | { kind: 'column' } | { kind: 'unclear'; names: LabelNutrient[] } | { kind: 'missing'; names: LabelNutrient[] };

/** Which card shows after a photo. Only a problem with one of the four main numbers stops the person; the rest is marked on the form. */
export function labelOutcome(d: LabelDraft): LabelOutcome {
  if (Object.keys(d.vals).length === 0 && d.differ.length === 0) return { kind: 'unreadable' };
  if (d.guessed) return { kind: 'column' };
  if (d.unclear.some((k) => MAIN.includes(k))) return { kind: 'unclear', names: d.unclear };
  if (d.missing.some((k) => MAIN.includes(k))) return { kind: 'missing', names: d.missing };
  return { kind: 'form' };
}

/** "protein", "protein or fiber", "calories, protein or fiber". */
function anyOf(names: readonly LabelNutrient[]): string {
  const w = names.map((k) => WORD[k]);
  return w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} or ${w[w.length - 1]}`;
}

export const unclearLine = (names: readonly LabelNutrient[]): string =>
  `We couldn't read ${anyOf(names)}. Take the photo again, or use the rest and fill ${names.length === 1 ? 'it' : 'those'} in yourself.`;
export const missingLine = (names: readonly LabelNutrient[]): string => `We didn't find ${anyOf(names)}. If the label goes on to another side, photograph that side too.`;
export const columnQuestion = (unit: PerUnit): string => `Which column is for 100 ${unit}?`;
/**
 * Under the column question. Left and Right are the table's outer columns: with three or more (not in the drawing, an
 * undrawn choice) the line says "several", and a column in the middle is "Neither one".
 */
export const columnNote = (columns: number): string => `We found ${columns > 2 ? 'several' : 'two'} columns but couldn't read their headings. Look at the pack and pick one.`;

const shown = (n: number): string => groupThousands(String(n));

/** One column's calories, carbs and fat (protein only when one of those is absent), so the person can match it to the pack. */
export function columnLine(r: Pick<LabelReading, 'vals'>): string {
  const v = r.vals;
  const parts: string[] = [];
  if (v.kcal !== undefined) parts.push(`${shown(v.kcal)} kcal`);
  if (v.carbs !== undefined) parts.push(`${shown(v.carbs)} g carbs`);
  if (v.fat !== undefined) parts.push(`${shown(v.fat)} g fat`);
  if (parts.length < 3 && v.protein !== undefined) parts.push(`${shown(v.protein)} g protein`);
  return parts.join(' · ');
}

/** What the form shows beside its boxes when it was filled from a photo. */
export interface LabelMarks {
  /** Boxes with the "Check" tag ('per' = Values per). It goes once the person types in the box. */
  check: CustomFoodField[];
  /** "Worked out from 1,590 kJ", under Calories. */
  kcalFrom: string | null;
  prepared: boolean;
}
export const NO_MARKS: LabelMarks = { check: [], kcalFrom: null, prepared: false };

/** The Create a food form filled from the photo. Name and brand are never filled; an unread box is empty, never 0. */
export function formFromDraft(d: LabelDraft): { form: CustomFoodForm; marks: LabelMarks } {
  const form: CustomFoodForm = { ...emptyCustomFoodForm(), mode: 'amount', per: d.basis === null ? '' : String(d.basis), perUnit: d.unit };
  for (const k of ORDER) {
    const v = d.vals[k];
    if (v !== undefined) form[FIELD[k]] = String(v);
  }
  return {
    form,
    marks: { check: [...(d.basisCheck ? (['per'] as const) : []), ...d.check.map((k) => FIELD[k])], kcalFrom: d.kj === null ? null : `Worked out from ${shown(d.kj)} kJ`, prepared: d.prepared },
  };
}

/** Typing in a box takes its "Check" tag away (and the kJ note, once the calories are the person's own). */
export function marksAfterChange(m: LabelMarks, key: CustomFoodField): LabelMarks {
  if (!m.check.includes(key) && !(key === 'kcal' && m.kcalFrom)) return m;
  return { ...m, check: m.check.filter((k) => k !== key), kcalFrom: key === 'kcal' ? null : m.kcalFrom };
}

/** The note above the form: the first sentence only when something is marked. */
export const labelNote = (m: LabelMarks): string =>
  `${m.check.length > 0 ? "We weren't sure about anything marked Check. If a box is empty, type the number from the pack. " : ''}Nothing is saved until you tap Save food.`;
