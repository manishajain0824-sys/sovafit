// The new logger's Sets card rows (logger v2, behind LOGGER_V2_ENABLED). Built from the same rows the current logger
// draws (setRows), so typing, ticking, pre-fill and deleting stay exactly the shared rules; only what the card shows
// changes. Pure: the components only draw it.
import { isBodyweightLoad, kgToInput, loggerRowCanDrop, type LogExerciseDoc, type Units } from '@caltracker/shared';
import type { LastResultSet } from './log-api';
import { setRows, type CellModel, type RowModel } from './log-flow-model';

/** The faint word in an empty added-weight box: bodyweight alone. */
export const BW_PLACEHOLDER = 'BW';

export type SetsCardModel = {
  /** The column headings, all one size: "SET", then one per box ("LB" / "+LB", "REPS", "TIME"). */
  headings: string[];
  rows: RowModel[];
  /** "Each side" in the card's header (the boxes keep the short LB / REPS); null for none. */
  pill: string | null;
  /** The exercise has the optional added weight column ("+LB", BW). */
  bodyweight: boolean;
};

/** The added-weight box: "+LB" heading, its number without the "+" (drawn beside it), faint "BW" when empty. */
function addedWeightCell(ex: LogExerciseDoc, setIndex: number, units: Units, base?: CellModel): CellModel {
  const kg = ex.sets[setIndex].actualWeightKg;
  const value = kg !== null && kg > 0 ? String(kgToInput(kg, units)) : '';
  // A pre-fill that is a number (last time's added weight) stays; a word hint ("+ lb") becomes BW.
  const placeholder = base && /^[\d.,]+$/.test(base.placeholder) ? base.placeholder : BW_PLACEHOLDER;
  return { field: 'weight', heading: `+${units.toUpperCase()}`, unit: units, value, placeholder, prefix: '+' };
}

/**
 * The Sets card for one exercise: no Last time column (the Last time button has it), short headings at one size,
 * "Each side" moved up to a pill, a drop's tag "↓". A bodyweight exercise gets the optional "+LB" box before REPS,
 * and its rows offer "Add drop set" only once a set has added weight (loggerRowCanDrop).
 */
export function setsCard(ex: LogExerciseDoc, units: Units, lastSets: readonly LastResultSet[], lastTime: readonly LastResultSet[] = lastSets): SetsCardModel {
  const bodyweight = isBodyweightLoad(ex);
  const rows = setRows(ex, units, lastSets, undefined, lastTime).map((row): RowModel => {
    const short = row.cells.map((c) => ({ ...c, heading: c.heading.replace(/ EACH$/, '') }));
    let cells = short;
    if (bodyweight) {
      const at = short.findIndex((c) => c.field === 'weight');
      cells = at >= 0 ? short.map((c, i) => (i === at ? addedWeightCell(ex, row.setIndex, units, c) : c)) : [addedWeightCell(ex, row.setIndex, units), ...short];
    }
    return {
      ...row,
      tag: row.tagKind === 'drop' ? '↓' : row.tag,
      cells,
      last: null,
      canDrop: loggerRowCanDrop(ex, row.setId, units, lastSets),
    };
  });
  // The set being worked on: the first open one (the card outlines it).
  const current = rows.find((r) => !r.done);
  const marked = rows.map((r) => (r === current ? { ...r, current: true } : r));
  const first = marked[0];
  const headings = ['SET', ...(first ? first.cells.map((c) => c.heading) : [])];
  return { headings, rows: marked, pill: ex.eachSide === true ? 'Each side' : null, bodyweight };
}
