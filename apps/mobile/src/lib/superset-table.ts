// A superset's sets as ONE table (coach advisor's board, 30 Nov; logger-changes board 28 Nov): a column group per
// exercise (its colour dot and short name over its LB | REPS columns), one line per round with a single ✓ that ticks
// the round for every exercise. Warm-ups get their own "W" lines at the top of round 1 and drops their own "↓" lines
// under their round, each filling only the exercises that have one. Pure: the screen draws what these return.
import { completeSetWith, resolveSetValues, uncompleteSet, type StepField, type WorkoutLogDoc, weightUnitOf } from '@caltracker/shared';
import type { LastResults } from './log-api';
import { prefillSets, waitsForWeight, type Progression, type RowModel, type SupersetPageModel } from './log-flow-model';

export type TableLineKind = 'warmup' | 'normal' | 'drop';

export type TableLine = {
  /** Stable while the page is open: `<round>-<kind>-<n>`. */
  key: string;
  round: number;
  kind: TableLineKind;
  /** The first column: the round's number, "W" or "↓". */
  tag: string;
  /** For screen readers: "Round 2", "Warm-up 1", "Round 2 drop set". */
  name: string;
  /** One per exercise column, in the page's exercise order; null when that exercise has no set on this line. */
  cells: Array<RowModel | null>;
  /** Every set on the line is ticked. */
  done: boolean;
  /**
   * How many of its sets are ticked: a line can be part done when one set was ticked on its own (the coach's site,
   * the lock-screen card, the stacked layout), so the ✓ shows it and ticks the rest.
   */
  ticked: number;
  /** The set after the last tick is on this line (outlined). */
  current: boolean;
  /** A round still to come: fainter suggestions. */
  faded: boolean;
  /** "Rest 1:30" under the round's last line, only when the rounds rest differently. */
  restLine: string | null;
};

/** The table's lines, round by round: its warm-ups, its working line, then its drops. */
export function supersetTableLines(model: Pick<SupersetPageModel, 'rounds' | 'exercises'>): TableLine[] {
  const columnOf = new Map(model.exercises.map((e, i) => [e.exerciseIndex, i]));
  const lines: TableLine[] = [];
  for (const round of model.rounds) {
    const warm: Array<Array<RowModel | null>> = [];
    const main: Array<RowModel | null> = model.exercises.map(() => null);
    const drops: Array<Array<RowModel | null>> = [];
    for (const entry of round.entries) {
      const col = columnOf.get(entry.exerciseIndex);
      if (col === undefined) continue;
      let w = 0;
      let d = 0;
      for (const row of entry.rows) {
        if (row.tagKind === 'warmup') {
          (warm[w] ??= model.exercises.map(() => null))[col] = row;
          w += 1;
        } else if (row.indented) {
          (drops[d] ??= model.exercises.map(() => null))[col] = row;
          d += 1;
        } else {
          main[col] = row;
        }
      }
    }
    const before = lines.length;
    const push = (kind: TableLineKind, n: number, cells: Array<RowModel | null>) => {
      const rows = cells.filter((c): c is RowModel => c !== null);
      if (rows.length === 0) return;
      const tag = kind === 'warmup' ? 'W' : kind === 'drop' ? '↓' : String(round.round);
      const name =
        kind === 'warmup'
          ? `Warm-up ${n + 1}`
          : kind === 'drop'
            ? `Round ${round.round} drop set${drops.length > 1 ? ` ${n + 1}` : ''}`
            : `Round ${round.round}`;
      lines.push({
        key: `${round.round}-${kind}-${n}`,
        round: round.round,
        kind,
        tag,
        name,
        cells,
        done: rows.every((r) => r.done),
        ticked: rows.filter((r) => r.done).length,
        current: rows.some((r) => r.current),
        faded: round.kind === 'future',
        restLine: null,
      });
    };
    warm.forEach((cells, n) => push('warmup', n, cells));
    push('normal', 0, main);
    drops.forEach((cells, n) => push('drop', n, cells));
    if (lines.length > before) lines[lines.length - 1].restLine = round.restLine;
  }
  return lines;
}

/** The exercise columns: each exercise's number fields and their headings ("LB", "REPS"), from any of its rows. */
export function tableColumns(model: Pick<SupersetPageModel, 'rounds' | 'exercises'>): Array<{ fields: StepField[]; headings: string[] }> {
  return model.exercises.map((ex) => {
    for (const r of model.rounds) {
      const row = r.entries.find((e) => e.exerciseIndex === ex.exerciseIndex)?.rows.find((x) => x.tagKind !== 'warmup' && !x.indented);
      if (row) return { fields: row.cells.map((c) => c.field), headings: row.cells.map((c) => c.heading) };
    }
    return { fields: [], headings: [] };
  });
}

/** The most exercises the table holds; more stack round by round as before. */
export const TABLE_MAX_EXERCISES = 3;
/** The smallest number the table draws (pt, at the app's text size): below it the columns are too narrow to read. */
export const TABLE_MIN_FONT = 14;
/** How many characters each kind of number is planned for ("22.5" / "135", "12", "1:30", "2.5"). */
const PLANNED_CHARS: Record<StepField, number> = { weight: 4, reps: 3, duration: 4, distance: 4, incline: 4, level: 3 };
/** A digit of the bold logging font is about this much of its size wide. */
const DIGIT_WIDTH = 0.56;
/** Inside a box: its border and a little air each side. */
const BOX_PAD = 8;
/** Fixed parts of a line: the tag (which also opens the line's menu) and the ✓ (pt). */
export const TABLE_TAG = 32;
export const TABLE_TICK = 44;
/** The line's own border each side (it outlines the current round) and the room right of the ✓, so the ✓ sits as far
 * from the line's right edge as the round number does from its left (design review). */
export const TABLE_LINE_BORDER = 2;
export const TABLE_TICK_MARGIN = 4;
/** Between two columns of one exercise, and (wider) between two exercises' groups. */
export const TABLE_GAP = 4;
export const TABLE_GROUP_GAP = 8;
/** The table's own padding, each side. */
export const TABLE_PAD = 4;
/**
 * The round number's extra touch area (it opens the round's menu): left to the card's edge and 4 pt past it into the
 * page's margin, right across the gap to the first box, so the target is at least 44 pt wide without drawing it wider.
 */
export const TABLE_TAG_SLOP = { top: 4, bottom: 4, left: TABLE_PAD + TABLE_LINE_BORDER + 4, right: TABLE_GAP } as const;

export type TablePlan =
  | { kind: 'table'; widths: number[][] }
  | { kind: 'stacked' };

/**
 * Whether the superset fits the one table in `width` pt, and each exercise's column widths. It stacks round by round
 * instead (today's layout) with more than 3 exercises, or when a column would be too narrow to show its planned
 * number at TABLE_MIN_FONT (grown with the phone's text size). Decided from the exercises' columns only, never from
 * what is typed, so typing never swaps the layout (and the keypad) away.
 */
export function supersetTablePlan(columns: ReadonlyArray<{ fields: readonly StepField[] }>, width: number, fontScale = 1): TablePlan {
  if (columns.length < 2 || columns.length > TABLE_MAX_EXERCISES || columns.some((c) => c.fields.length === 0)) return { kind: 'stacked' };
  const font = TABLE_MIN_FONT * Math.max(1, fontScale);
  const need = (f: StepField) => PLANNED_CHARS[f] * DIGIT_WIDTH * font + BOX_PAD;
  const count = columns.reduce((n, c) => n + c.fields.length, 0);
  const gaps = columns.reduce((n, c) => n + (c.fields.length - 1) * TABLE_GAP, 0) + (columns.length - 1) * TABLE_GROUP_GAP + 2 * TABLE_GAP;
  const free = width - 2 * TABLE_PAD - 2 * TABLE_LINE_BORDER - TABLE_TAG - TABLE_TICK - TABLE_TICK_MARGIN - gaps;
  const minimum = columns.reduce((n, c) => n + c.fields.reduce((m, f) => m + need(f), 0), 0);
  if (count === 0 || free < minimum) return { kind: 'stacked' };
  // The room left over goes to every column in proportion to what it needs.
  const k = free / minimum;
  return { kind: 'table', widths: columns.map((c) => c.fields.map((f) => Math.floor(need(f) * k))) };
}

/**
 * The one-table superset layout is OFF (owner decision, 30 Nov: the table is too crowded). Every superset shows the
 * stacked rounds, one card per round with a row per exercise. The table code stays behind this switch.
 */
export const SUPERSET_TABLE_ENABLED = false;

/** The superset page's layout: the stacked rounds while SUPERSET_TABLE_ENABLED is off, else supersetTablePlan. */
export function supersetPagePlan(
  columns: ReadonlyArray<{ fields: readonly StepField[] }>,
  width: number,
  fontScale = 1,
  enabled = SUPERSET_TABLE_ENABLED,
): TablePlan {
  return enabled ? supersetTablePlan(columns, width, fontScale) : { kind: 'stacked' };
}

/**
 * A detail after the name (" - Medium Grip", " -Pronated Grip", " – Wide", "(Cable)"): left off the short label over its
 * columns. Only a dash after a space starts one, so a hyphen inside a name stays ("T-Bar Row", "Chin-Up", "EZ-Bar Curl").
 */
const TRAILING_DETAIL = /\s+[-–—].*$|\s*\(.*$/;

/**
 * The short label over each exercise's columns on a phone (design review): the telling word, its last one ("Cable
 * Crossover" → "Crossover", "Kettlebell Upright Row" → "Row", "Dumbbell Bicep Curl" → "Curl"), never the equipment
 * cut short ("Dumb…"). Anything after " - " or "(" is left off ("Barbell Bench Press - Medium Grip" → "Press"). When
 * two exercises would read the same, each takes one more word until they differ ("Bicep Curl", "Hammer Curl";
 * "Seated Cable Row", "Standing Cable Row"), and the full name when nothing shorter tells them apart.
 */
export function columnLabels(names: readonly string[]): string[] {
  const words = names.map((n) => n.replace(TRAILING_DETAIL, '').trim().split(/\s+/).filter(Boolean));
  const last = (w: string[], k: number) => w.slice(-k).join(' ').toLowerCase();
  return words.map((w, i) => {
    const clash = (k: number) => words.some((o, j) => j !== i && last(o, k) === last(w, k));
    let k = 1;
    while (k < w.length && clash(k)) k += 1;
    return clash(k) ? names[i].trim() : w.slice(-k).join(' ');
  });
}

/**
 * The size of one box's number: the logging size when it fits, smaller for a long number in a narrow column ("132.5"),
 * never under 12 pt.
 */
export function tableNumberSize(text: string, columnWidth: number, logSize: number): number {
  const chars = Math.max(2, text.length);
  return Math.max(12, Math.min(logSize, Math.floor((columnWidth - BOX_PAD) / (chars * DIGIT_WIDTH))));
}

/**
 * How wide each character of the logging number font (Bricolage Grotesque ExtraBold) is, as a share of the font size:
 * its advance widths, read from the font file. Digits are not all as wide ("1" is about half a "0"), and ":" and "."
 * are narrow, so a time like "30:00" or a weight like "132.5" is measured by its own characters. Anything else (a
 * placeholder like "BW") counts as wide as the widest digit.
 */
const GLYPH_EM: Readonly<Record<string, number>> = {
  '0': 0.67,
  '1': 0.36,
  '2': 0.613,
  '3': 0.611,
  '4': 0.638,
  '5': 0.615,
  '6': 0.662,
  '7': 0.517,
  '8': 0.661,
  '9': 0.658,
  '.': 0.252,
  ':': 0.262,
  '+': 0.534,
  '-': 0.359,
  '–': 0.545,
};
const WIDE_EM = 0.7;

/** The text's width in ems of the logging number font. */
export function numberWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) em += GLYPH_EM[ch] ?? WIDE_EM;
  return em;
}

/**
 * What a logger box leaves for its number: its 4 pt padding and 1.5 pt border each side (the bigger focused border is
 * only drawn while typing, when the box scrolls instead of wrapping), and 1 pt to spare. TIGHT_BOX_PAD: a box with
 * 2 pt padding (a row of three or more boxes, see rowBoxes).
 */
export const ROW_BOX_PAD = 2 * 4 + 2 * 1.5 + 1;
export const TIGHT_BOX_PAD = 2 * 2 + 2 * 1.5 + 1;

/**
 * How the classic logger shares a row between its boxes. Two boxes (weight × reps) split it evenly, as before. With
 * three or more (a cardio row: time, distance and incline or level) the time box is half as wide again, since
 * "30:00" is the longest number on the row, and every box keeps 2 pt padding instead of 4, so the numbers stay
 * readable on an iPhone SE.
 */
/**
 * A classic row of three or more boxes is too narrow for "DIST (MI)" or "INCLINE %" on one line at a readable size, so
 * its headings go on two short lines ("DIST" over "MI", "INCL" over "%") and share one size (tightHeadingSize).
 */
export function tightHeading(heading: string): string {
  const dist = /^DIST \((KM|MI)\)$/.exec(heading);
  if (dist) return `DIST\n${dist[1]}`;
  if (heading === 'INCLINE %') return 'INCL\n%';
  if (heading === 'LEVEL') return 'LVL';
  return heading.replace(' ', '\n');
}

/** A capital of the heading font (Bricolage Grotesque Medium), as a share of its size, and the headings' tracking. */
const HEADING_EM = 0.66;
const HEADING_TRACKING = 0.6;

/**
 * One size for every heading of a classic row of three or more boxes: the caption `size` when every line fits its box,
 * else the size the longest line needs, unscaled (the text draws at `size × textScale`). Unknown width: `size`.
 */
export function tightHeadingSize(headings: readonly string[], boxWidths: readonly number[], size: number, textScale: number): number {
  const scale = textScale > 0 ? textScale : 1;
  let fit = Infinity;
  headings.forEach((h, i) => {
    const w = boxWidths[i] ?? 0;
    if (w <= 0) return;
    for (const line of h.split('\n')) {
      fit = Math.min(fit, (w - 2 - line.length * HEADING_TRACKING) / (line.length * HEADING_EM));
    }
  });
  if (fit >= size * scale) return size;
  return Math.max(8, Math.floor(fit)) / scale;
}

export function rowBoxes(fields: readonly string[]): { flex: number[]; tight: boolean } {
  const many = fields.length >= 3;
  return { flex: fields.map((f) => (many && f === 'duration' ? 1.5 : 1)), tight: many };
}
/** The smallest number a logger box draws, on screen. */
const MIN_DRAWN = 12;

/**
 * One size for the numbers of a whole table (every row of one exercise: a cardio row has four boxes, and "30:00" or
 * "1:02:05" must never wrap): the logging `size` while every number fits its box at the phone's text size (so an
 * ordinary weight × reps table looks exactly as before), else the largest size at which the widest one fits, the same
 * for every box. `textScale` is the phone's text size as the box applies it (font scale, capped at the logger's
 * maximum): the box draws `size × textScale`, so the fit is worked out at that size and given back unscaled.
 * Unknown width (first layout): `size`.
 */
export function rowNumberSize(
  texts: readonly string[],
  boxWidth: number,
  size: number,
  textScale: number,
  opts: { flex?: readonly number[]; pad?: number } = {},
): number {
  if (boxWidth <= 0) return size;
  const scale = textScale > 0 ? textScale : 1;
  const pad = opts.pad ?? ROW_BOX_PAD;
  // The largest drawn size at which every text fits its own box (boxWidth is a 1-wide box; flex widens one).
  let fit = Infinity;
  texts.forEach((t, i) => {
    const em = numberWidthEm(t);
    if (em > 0) fit = Math.min(fit, (boxWidth * (opts.flex?.[i] ?? 1) - pad) / em);
  });
  if (fit >= size * scale) return size;
  const drawn = Math.max(MIN_DRAWN, Math.floor(fit));
  return Math.min(size, drawn / scale);
}

/** One set on a table line: its exercise (log id) and the set. */
export type LineSet = { logExerciseId: string; setId: string };

/** What a line's ✓ needs to fill an open set with the numbers its boxes show (the logger's own pre-fill). */
export type TickContext = { last: LastResults; progression: Progression; nowIso: string };

/**
 * The round ✓ on a table line, as one edit: `done` (the line is ticked) unticks every set on it, keeping their
 * numbers; otherwise every open set is ticked with what its boxes show. A set ticked meanwhile (the lock screen, the
 * coach's site) is left as it is (completeSetWith never overwrites a ticked set). An exercise added this session with no
 * weight to save yet stays open (waitsForWeight). `skipped` (set ids from a round menu's "Skip <exercise> this round",
 * now or earlier) stay open: recorded as not done, never with made-up numbers, also when the round's ✓ is tapped
 * again. Only typing in a skipped set's box takes it off the list (the screen does that).
 */
export function tickLine(
  log: WorkoutLogDoc,
  sets: readonly LineSet[],
  done: boolean,
  ctx: TickContext,
  skipped: ReadonlySet<string> = new Set(),
): WorkoutLogDoc {
  if (done) return sets.reduce((acc, s) => uncompleteSet(acc, s.setId, ctx.nowIso), log);
  return sets
    .filter((s) => !skipped.has(s.setId))
    .reduce((acc, s) => {
      const doc = acc.blocks.flatMap((b) => b.exercises).find((x) => x.id === s.logExerciseId);
      const set = doc?.sets.find((x) => x.id === s.setId);
      if (!doc || !set || set.completedAt !== null) return acc;
      const values = resolveSetValues(doc, s.setId, prefillSets(doc, ctx.last, ctx.progression), weightUnitOf(ctx.progression.units));
      // An exercise just added to the superset with no weight yet stays open (as if skipped) until one is typed.
      if (waitsForWeight(acc, doc, values)) return acc;
      return completeSetWith(acc, s.setId, values, ctx.nowIso);
    }, log);
}

/** About how wide a character of the column labels' bold caption is (pt, at the app's text size). */
const LABEL_CHAR = 7.4;
/** The number dot and its gap before the label. */
const LABEL_DOT = 28;

/**
 * Whether an exercise's label fits over its columns beside its number dot. When it doesn't, only the dot shows (it
 * matches the card above), never a word cut short like "Crosso…" (design review).
 */
export function labelFits(label: string, groupWidth: number, fontScale = 1): boolean {
  return label.length * LABEL_CHAR * Math.max(1, fontScale) <= groupWidth - LABEL_DOT;
}
