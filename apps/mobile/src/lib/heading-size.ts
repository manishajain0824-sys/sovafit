// The one size of the Sets card's column headings when they must share it (assisted exercises). Pure, no imports.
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

/** Text size above which "lifted" gets its own line under the number: up to here it fits in the row's spare room. */
const NOTE_OVER_ROW_MAX = 1.1;

/** Whether the small word under a number ("lifted") takes room of its own, so the row grows, instead of lying over it. */
export function noteTakesRoom(fontScale: number): boolean {
  return fontScale > NOTE_OVER_ROW_MAX;
}
