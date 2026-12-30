// Where each dot's number goes on the client charts, so none sits on a line, a dot or another number.

export type ChartSpot = { x: number; y: number };
export type ChartBox = { x0: number; y0: number; x1: number; y1: number };

/** A number's text is 14 px: it reaches this far above and below its baseline. */
const ASCENT = 11;
const DESCENT = 1;
/** Clear space kept between two numbers, side by side. */
const APART = 8;
const DOT = 6;

const overlap = (a: ChartBox, b: ChartBox, gapX = 0) => a.x0 < b.x1 + gapX && b.x0 < a.x1 + gapX && a.y0 < b.y1 && b.y0 < a.y1;

/** Whether the straight stretch from `a` to `b` passes through the box. */
function crosses(a: ChartSpot, b: ChartSpot, box: ChartBox): boolean {
  let from = 0;
  let to = 1;
  for (const [start, delta, min, max] of [
    [a.x, b.x - a.x, box.x0, box.x1],
    [a.y, b.y - a.y, box.y0, box.y1],
  ] as const) {
    if (delta === 0) {
      if (start < min || start > max) return false;
      continue;
    }
    const [near, far] = [(min - start) / delta, (max - start) / delta].sort((m, n) => m - n) as [number, number];
    from = Math.max(from, near);
    to = Math.min(to, far);
  }
  return from <= to;
}

/**
 * A place for each dot's number (the text's middle and baseline): above the dot, else to its left, right or below,
 * whichever is clear of the lines, the dots, the numbers already placed (`taken`) and the plot's sides. With no clear
 * place the number is left out (null). The picked dot's number is placed first and always shows.
 */
export function placePointNumbers({
  dots,
  widths,
  picked,
  lines,
  taken = [],
  left,
  right,
}: {
  dots: readonly ChartSpot[];
  widths: readonly number[];
  picked: number;
  lines: readonly (readonly ChartSpot[])[];
  taken?: readonly ChartBox[];
  left: number;
  right: number;
}): (ChartSpot | null)[] {
  const used: ChartBox[] = [...taken];
  const placed: (ChartSpot | null)[] = dots.map(() => null);
  const order = [picked, ...dots.map((_, i) => i).filter((i) => i !== picked)];
  for (const i of order) {
    const dot = dots[i];
    if (!dot) continue;
    const half = widths[i]! / 2;
    const beside = half + DOT + 3;
    const spots: ChartSpot[] = [
      { x: dot.x, y: dot.y - 13 },
      { x: dot.x - beside, y: dot.y + 5 },
      { x: dot.x + beside, y: dot.y + 5 },
      { x: dot.x, y: dot.y + 22 },
    ];
    const boxOf = (s: ChartSpot): ChartBox => ({ x0: s.x - half, y0: s.y - ASCENT, x1: s.x + half, y1: s.y + DESCENT });
    const clear = spots.find((s) => {
      const box = boxOf(s);
      return (
        box.x0 >= left &&
        box.x1 <= right &&
        !used.some((u) => overlap(box, u, APART)) &&
        !dots.some((d, k) => k !== i && overlap(box, { x0: d.x - DOT, y0: d.y - DOT, x1: d.x + DOT, y1: d.y + DOT })) &&
        !lines.some((line) => line.some((p, k) => k > 0 && crosses(line[k - 1]!, p, box)))
      );
    });
    const spot = clear ?? (i === picked ? spots[0]! : null);
    if (spot) used.push(boxOf(spot));
    placed[i] = spot;
  }
  return placed;
}
