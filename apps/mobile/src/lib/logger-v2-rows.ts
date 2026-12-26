// The new logger's Sets card rows (logger v2; who sees it: lib/logger-v2-flag.ts). Built from the same rows the current logger
// draws (setRows), so typing, ticking, pre-fill and deleting stay exactly the shared rules; only what the card shows
// changes. Pure: the components only draw it.
import { isAssistedName, isBodyweightLoad, isCardio, kgToInput, loggerRowCanDrop, loggerSetValues, rowWords, weightReadsEach, type LogExerciseDoc, weightUnitOf, type UnitsLike } from '@caltracker/shared';
import type { LastResultSet } from './log-api';
import { setRows, type CellModel, type RowModel } from './log-flow-model';

/** The faint word in an empty added-weight box: bodyweight alone. */
export const BW_PLACEHOLDER = 'BW';

/** Average advance of a bold capital letter, in em (headingSize's estimate), and the headings' letter spacing in pt. */
const HEADING_EM = 0.7;
const HEADING_TRACKING = 0.8;

/**
 * The ONE size of the column headings (SET, LB ASSIST, REPS) when they have to share it (owner, 30 Nov): the base size
 * while every heading fits its column, else the largest size at which the widest does, for all of them, never below
 * 70% of the base. `textScale` is the phone's text size as the headings apply it (the drawn size is size x scale; the
 * result is unscaled). A column of unknown width (first layout) leaves the base size.
 */
export function headingSize(headings: readonly string[], widths: { set: number; box: number }, size: number, textScale: number): number {
  const scale = textScale > 0 ? textScale : 1;
  let fit = Infinity;
  headings.forEach((h, i) => {
    const width = i === 0 ? widths.set : widths.box;
    if (width <= 0 || h.length === 0) return;
    fit = Math.min(fit, (width / h.length - HEADING_TRACKING) / HEADING_EM);
  });
  if (fit >= size * scale) return size;
  return Math.max(size * 0.7, Math.min(size, fit / scale));
}

export type SetsPill = 'Weight per hand' | 'Each side';

export type SetsCardModel = {
  /** The column headings, all one size: "SET", then one per box ("LB" / "+LB", "REPS", "TIME"). */
  headings: string[];
  rows: RowModel[];
  /** "Weight per hand" then "Each side" in the card's header (the boxes keep the short LB / REPS); empty for none. */
  pills: SetsPill[];
  /** An assisted exercise: its weight is help, so the heading says ASSIST (LB ASSIST) and the headings share one size. */
  assisted: boolean;
  /** The exercise has the optional added weight column ("+LB", BW). */
  bodyweight: boolean;
  /** Cardio (treadmill, bike...): one session with intervals; no drop sets. */
  cardio: boolean;
  /** The card's title and add button: "Sets" / "Add set", or "Session" / "Add interval" for cardio. */
  title: string;
  addTitle: string;
};

/**
 * The added-weight box: "+LB" heading, its number without the "+" (drawn beside it). Empty, it shows the pre-fill the
 * way a weight box does (the client's earlier set, the plan, then last time: loggerSetValues), else a faint "BW". A
 * ticked set shows only what was saved.
 */
function addedWeightCell(ex: LogExerciseDoc, setIndex: number, units: UnitsLike, lastSets: readonly LastResultSet[]): CellModel {
  const set = ex.sets[setIndex];
  const kg = set.actualWeightKg;
  const value = kg !== null && kg > 0 ? String(kgToInput(kg, weightUnitOf(units))) : '';
  const pre = set.completedAt === null ? loggerSetValues(ex, set.id, lastSets, weightUnitOf(units)).weightKg : null;
  const placeholder = pre !== null && pre > 0 ? String(kgToInput(pre, weightUnitOf(units))) : BW_PLACEHOLDER;
  return { field: 'weight', heading: `+${weightUnitOf(units).toUpperCase()}`, unit: weightUnitOf(units), value, placeholder, prefix: '+' };
}

/**
 * The Sets card for one exercise: no Last time column (the Last time button has it), short headings at one size,
 * "Each side" moved up to a pill, a drop's tag "↓". A bodyweight exercise gets the optional "+LB" box before REPS,
 * and its rows offer "Add drop set" only once a set has added weight (loggerRowCanDrop).
 */
export function setsCard(
  ex: LogExerciseDoc,
  units: UnitsLike,
  lastSets: readonly LastResultSet[],
  lastTime: readonly LastResultSet[] = lastSets,
  /** A superset step's round: these rows are the ones being worked on (outlined). Unset: the first open row. */
  currentSetIds?: readonly string[],
): SetsCardModel {
  const bodyweight = isBodyweightLoad(ex);
  const cardio = isCardio(ex.trackingType);
  const words = rowWords(ex.trackingType);
  // An assisted exercise's weight is help: the heading says so, and a set ticked BEFORE a swap to it (the swap marks it
  // `assisted: false`, saved with the tick) is "lifted", since the heading would call it help. Never guessed from the number.
  const assisted = isAssistedName(ex.exerciseName);
  const rows = setRows(ex, units, lastSets, undefined, lastTime).map((row): RowModel => {
    const short = row.cells.map((c) => ({ ...c, heading: c.heading.replace(/ EACH$/, '') }));
    let cells = short;
    if (bodyweight) {
      const at = short.findIndex((c) => c.field === 'weight');
      cells = at >= 0 ? short.map((c, i) => (i === at ? addedWeightCell(ex, row.setIndex, units, lastSets) : c)) : [addedWeightCell(ex, row.setIndex, units, lastSets), ...short];
    }
    const lifted = assisted && row.done && ex.swappedFrom?.done?.some((d) => d.setId === row.setId && d.assisted === false) === true;
    if (assisted) {
      cells = cells.map((c) => (c.field === 'weight' ? { ...c, heading: `${c.heading} ASSIST`, assist: true as const, ...(lifted ? { note: 'lifted' as const } : {}) } : c));
    }
    return {
      ...row,
      ...(lifted ? { lifted: true as const } : {}),
      tag: row.tagKind === 'drop' ? '↓' : row.tag,
      cells,
      last: null,
      // What ✓ saves: with a bodyweight exercise's added-weight pre-fill.
      values: loggerSetValues(ex, row.setId, lastSets, weightUnitOf(units)),
      canDrop: !cardio && loggerRowCanDrop(ex, row.setId, weightUnitOf(units), lastSets),
    };
  });
  // The set being worked on: the superset round's rows, else the first open one (the card outlines it).
  const current = currentSetIds ? null : rows.find((r) => !r.done);
  const marked = rows.map((r) => ((currentSetIds ? currentSetIds.includes(r.setId) : r === current) ? { ...r, current: true } : { ...r, current: false }));
  const first = marked[0];
  const headings = [cardio ? '#' : 'SET', ...(first ? first.cells.map((c) => c.heading) : [])];
  return {
    headings,
    rows: marked,
    pills: [...(weightReadsEach(ex) ? (['Weight per hand'] as const) : []), ...(ex.eachSide === true ? (['Each side'] as const) : [])],
    assisted,
    bodyweight,
    cardio,
    title: words.heading,
    addTitle: words.add.replace(/^\+ /, ''),
  };
}
