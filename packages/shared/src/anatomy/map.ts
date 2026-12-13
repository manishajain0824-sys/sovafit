import { FIGURE_AREAS, FIGURE_HIT_PAD, FIGURE_MUSCLES, FIGURE_WIDTH, hasPinAnchor, pathBoxCentre, pinPoints, regionOnView, viewerLeftSide } from './figure';
import { BODY_AREAS, MUSCLE_GROUPS, bodyRegion, type BodyAreaId, type BodyRegionId, type BodySide, type BodyView, type MuscleId } from './muscles';
import { flagTitle } from './client-flags';
import { FLAG_TYPE_LABELS, type ClientFlag } from './flags';

/**
 * The body map's tap targets and flag pins, shared by the coach website (apps/web/src/components/body-map) and the
 * client app (the You tab's Injuries & limitations), so both pick and pin exactly the same regions.
 */

export type RegionSide = BodySide | 'none';

/** Keyed `${id}.L` / `${id}.R` (the client's own sides), or `${id}` for a one-piece region (abs). */
export const regionKey = (id: string, side: RegionSide) => (side === 'none' ? id : `${id}.${side}`);

export type MapTarget = { id: BodyRegionId; side: RegionSide; kind: 'muscle' | 'area' };

/**
 * The tappable regions of a view, in keyboard order: muscles top to bottom, the viewer's left half before the right,
 * then the body areas (joints). A one-piece region (abs) is one target.
 */
export function mapTargets(view: BodyView, withAreas: boolean): MapTarget[] {
  const left = viewerLeftSide(view);
  const right: BodySide = left === 'L' ? 'R' : 'L';
  const out: MapTarget[] = [];
  for (const m of MUSCLE_GROUPS) {
    if (!regionOnView(m.id, view)) continue;
    if (m.sides === 'none') out.push({ id: m.id, side: 'none', kind: 'muscle' });
    else out.push({ id: m.id, side: left, kind: 'muscle' }, { id: m.id, side: right, kind: 'muscle' });
  }
  if (withAreas) for (const a of BODY_AREAS) out.push({ id: a.id, side: left, kind: 'area' }, { id: a.id, side: right, kind: 'area' });
  return out;
}

/** `title`: what the pin is, "1. Right shoulder · Pain" (when the flag's type is known), for hover and screen readers. */
export type MapPin = {
  key: string;
  label: string;
  x: number;
  y: number;
  title?: string;
  name?: string;
  /** The label beside the figure, in parts ("R" "shoulder" "Pain"), so a tight one shortens the body part only. */
  short?: FlagLabel;
  /** The flag it belongs to: a Both flag has a pin on each side, and gets one label. */
  group?: string;
  /** A shared pin's flags ("2,3"): one label for the pin, a line per flag. */
  lines?: readonly MapPin[];
  /** The body part and side it marks (flagPins), so a nudged pin can stay on it. */
  on?: { region: BodyRegionId; side: RegionSide };
};

/**
 * Numbered pins for flags on one view: flag n (1-based, in the order given) on each point of its region and side.
 * General flags (no region) and regions not on this view get none. Flags with a type also get a title.
 */
export function flagPins(flags: readonly (Pick<ClientFlag, 'id' | 'region' | 'side'> & { type?: ClientFlag['type'] })[], view: BodyView): MapPin[] {
  return flags.flatMap((f, i) => {
    if (f.region === null) return [];
    const name = f.type ? flagTitle({ region: f.region, side: f.side, type: f.type }) : null;
    const title = name && f.type ? { title: `${i + 1}. ${name}`, name, short: flagLabel(f.region, f.side, f.type) } : {};
    return pinPoints(f.region, f.side, view).map((p, j) => ({
      key: `${f.id}-${j}`,
      label: String(i + 1),
      x: p.x,
      y: p.y,
      group: f.id,
      on: { region: f.region!, side: pinSide(f.region!, f.side, view, p.x) },
      ...title,
    }));
  });
}

/**
 * A flag's short label, "R shoulder · Pain", "L knee · Pain", "Knees · Pain" (both), "Neck · Injury" (centre): the side
 * stays as a letter (the front view mirrors the back, so where the label sits can't say it), the body part may be cut
 * short, the type never.
 */
export type FlagLabel = { side: 'L' | 'R' | null; part: string; type: string };

export function flagLabel(id: BodyRegionId, side: ClientFlag['side'], type: ClientFlag['type']): FlagLabel {
  const r = bodyRegion(id);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const typeWord = FLAG_TYPE_LABELS[type];
  if (!r) return { side: null, part: id, type: typeWord };
  if (side === 'both') return { side: null, part: cap(r.plural ?? r.name), type: typeWord };
  if (side === 'centre') return { side: null, part: r.name, type: typeWord };
  // "shoulder", "knee", but "TFL" stays as it is.
  const part = r.singular ?? r.name;
  return { side, part: /^[A-Z]{2,}/.test(part) ? part : part.charAt(0).toLowerCase() + part.slice(1), type: typeWord };
}

/** The short label as one line: "R shoulder · Pain". */
export const flagLabelText = (l: FlagLabel) => `${l.side ? `${l.side} ` : ''}${l.part} · ${l.type}`;

/** The flags with a pin on one view, as their titles ("1. Right shoulder · Pain"), once each: the map's labels. */
export function flagMapLabels(flags: readonly (Pick<ClientFlag, 'id' | 'region' | 'side'> & { type: ClientFlag['type'] })[], view: BodyView): string[] {
  return [...new Set(flagPins(flags, view).flatMap((p) => (p.title ? [p.title] : [])))];
}

/** Which flag numbers sit on a region and side (for its accessible name). */
export function flagNumbersOn(flags: readonly Pick<ClientFlag, 'region' | 'side'>[], id: string, side: RegionSide): number[] {
  return flags.flatMap((f, i) =>
    f.region === id && (side === 'none' || f.side === side || f.side === 'both' || f.side === 'centre') ? [i + 1] : [],
  );
}

type Point = { x: number; y: number };

/** A shape's outline as points per piece (its path's numbers in pairs, control points included: close enough for a tap). A region drawn in several pieces (the abs, the quads) is one shape. */
const outlineCache = new Map<string, Point[][]>();
function outline(d: string): Point[][] {
  const hit = outlineCache.get(d);
  if (hit) return hit;
  const pieces = d
    .split(/(?=M)/)
    .map((part) => {
      const n = (part.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      const pts: Point[] = [];
      for (let i = 0; i + 1 < n.length; i += 2) pts.push({ x: n[i]!, y: n[i + 1]! });
      return pts;
    })
    .filter((pts) => pts.length > 0);
  outlineCache.set(d, pieces);
  return pieces;
}
const inShape = (p: Point, d: string) => outline(d).some((poly) => inside(p, poly));
const shapeDistance = (p: Point, d: string) => Math.min(...outline(d).map((poly) => edgeDistance(p, poly)));

function inside(p: Point, poly: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function edgeDistance(p: Point, poly: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

const padCentres = new Map<string, Point>();
/** Is the point within a muscle's centre pad (FIGURE_HIT_PAD)? */
function inPad(p: Point, view: BodyView, id: string, d: string): boolean {
  const key = `${view}.${id}`;
  let c = padCentres.get(key);
  if (!c) padCentres.set(key, (c = pathBoxCentre(d)));
  return Math.hypot(p.x - c.x, p.y - c.y) <= FIGURE_HIT_PAD;
}

/**
 * What a tap at `point` (figure units, the 200 × 420 drawing) lands on, as the coach website's map draws it: a joint
 * inside its circle first (they sit on top), then the muscle whose shape holds the point. A miss within `tolerance`
 * units snaps to the closest region, so a small figure still has 44 pt targets (pass 22 pt in figure units). The
 * side is the client's own: the viewer's left half is the client's right on the front and their left on the back.
 */
export function hitTarget(view: BodyView, point: Point, { areas = false, tolerance = 0 }: { areas?: boolean; tolerance?: number } = {}): MapTarget | null {
  const left = viewerLeftSide(view);
  const onLeft = point.x <= FIGURE_WIDTH / 2;
  const side: BodySide = onLeft ? left : left === 'L' ? 'R' : 'L';
  // Every shape is drawn on the viewer's left half; a point on the right half is mirrored onto it.
  const p = onLeft ? point : { x: FIGURE_WIDTH - point.x, y: point.y };
  const muscleSide = (id: MuscleId): RegionSide => (bodyRegion(id)?.sides === 'none' ? 'none' : side);

  if (areas) {
    for (const [id, a] of Object.entries(FIGURE_AREAS) as [BodyAreaId, (typeof FIGURE_AREAS)[BodyAreaId]][]) {
      if (Math.hypot(p.x - a.x, p.y - a.y) <= a.r) return { id, side, kind: 'area' };
    }
  }
  const shapes = Object.entries(FIGURE_MUSCLES[view]) as [MuscleId, string][];
  // Drawn later = on top, so look from the last shape back.
  for (let i = shapes.length - 1; i >= 0; i--) {
    const [id, d] = shapes[i]!;
    if (inShape(p, d) || inPad(p, view, id, d)) return { id, side: muscleSide(id), kind: 'muscle' };
  }
  if (tolerance <= 0) return null;
  let best: { target: MapTarget; distance: number } | null = null;
  const consider = (target: MapTarget, distance: number) => {
    if (distance <= tolerance && (best === null || distance < best.distance)) best = { target, distance };
  };
  if (areas) {
    for (const [id, a] of Object.entries(FIGURE_AREAS) as [BodyAreaId, (typeof FIGURE_AREAS)[BodyAreaId]][]) {
      consider({ id, side, kind: 'area' }, Math.hypot(p.x - a.x, p.y - a.y) - a.r);
    }
  }
  for (const [id, d] of shapes) consider({ id, side: muscleSide(id), kind: 'muscle' }, shapeDistance(p, d));
  return (best as { target: MapTarget } | null)?.target ?? null;
}

/**
 * What a tap at `point` means when pins are drawn: the flag pin whose ring (`ring`, drawing units, as the caller
 * draws it) holds the point, as its body part and side (MapPin.on), the nearest one first; otherwise the body part
 * under the point (hitTarget). So tapping a pin always opens its own flag, even where the pin sits off its shape
 * (PIN_ANCHOR: the adductor pin is on the inner thigh, over the quads' shape).
 */
export function pinOrRegionAt(
  view: BodyView,
  point: Point,
  pins: readonly MapPin[],
  ring: number,
  options: { areas?: boolean; tolerance?: number } = {},
): MapTarget | null {
  let best: { pin: MapPin & { on: NonNullable<MapPin['on']> }; d: number } | null = null;
  for (const p of pins) {
    if (!p.on) continue;
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d <= ring && (best === null || d < best.d)) best = { pin: p as MapPin & { on: NonNullable<MapPin['on']> }, d };
  }
  if (best) {
    const { region, side } = best.pin.on;
    return { id: region, side, kind: bodyRegion(region)?.kind === 'area' ? 'area' : 'muscle' };
  }
  return hitTarget(view, point, options);
}

/** The client's side a pin at x marks (the front view mirrors): for a one-piece region, none. */
function pinSide(region: BodyRegionId, side: ClientFlag['side'], view: BodyView, x: number): RegionSide {
  if (bodyRegion(region)?.sides === 'none') return 'none';
  if (side === 'L' || side === 'R') return side;
  const left = viewerLeftSide(view);
  return x < FIGURE_WIDTH / 2 ? left : left === 'L' ? 'R' : 'L';
}

/**
 * Pins of different flags on the same spot (a Both knees pain and a left knee injury) drawn as one pin, "2,3": a pin
 * never moves off its body part to make room. `members` are the flags' own pins, at the shared pin's place.
 */
export function mergeColocatedPins(pins: readonly MapPin[], within = 1): { drawn: MapPin[]; members: Map<string, MapPin[]> } {
  const drawn: MapPin[] = [];
  const members = new Map<string, MapPin[]>();
  for (const p of pins) {
    const at = drawn.find((d) => Math.hypot(d.x - p.x, d.y - p.y) < within);
    if (!at) {
      drawn.push({ ...p });
      members.set(p.key, [p]);
      continue;
    }
    const list = members.get(at.key)!;
    list.push(p);
    at.label = list.map((m) => m.label).join(',');
    const titles = list.flatMap((m) => (m.title ? [m.title] : []));
    if (titles.length) at.title = titles.join('; ');
  }
  return { drawn, members };
}

/**
 * Pins nudged apart so no two sit closer than `minDistance` (drawing units): the neck and a shoulder, say, would
 * otherwise overlap. Pairs move apart mostly up and down (along the limbs), each pin at most `maxShift` from its place,
 * and never off its body part: with a view, a pin whose new place is not on its region (shared hitTarget) stays where
 * it was (an anchored pin, PIN_ANCHOR, may move anywhere on its own half). Merge pins on the same spot first (mergeColocatedPins). Order and labels stay as they are.
 */
export function separatePins(pins: readonly MapPin[], minDistance: number, { maxShift = minDistance * 0.6, view }: { maxShift?: number; view?: BodyView } = {}): MapPin[] {
  const out = pins.map((p) => ({ ...p }));
  const home = pins.map((p) => ({ x: p.x, y: p.y }));
  const onRegion = (p: MapPin, at: Point) => {
    if (!view || !p.on) return true;
    // An anchored pin (PIN_ANCHOR) sits off its shape by design: it may move, but never across the middle.
    if (hasPinAnchor(p.on.region, view)) return p.on.side === 'none' || (at.x < FIGURE_WIDTH / 2) === (p.x < FIGURE_WIDTH / 2);
    const hit = hitTarget(view, at, { areas: true });
    return hit !== null && hit.id === p.on.region && (hit.side === p.on.side || hit.side === 'none' || p.on.side === 'none');
  };
  // A pin whose own place isn't a hit (an edge case of the drawing) never moves.
  const frozen = out.map((p) => !onRegion(p, p));
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d >= minDistance - 0.01) continue;
        // Along the limb: half weight sideways. Level pins (both knees) still part sideways.
        let dx = (b.x - a.x) * 0.5;
        let dy = b.y - a.y;
        if (Math.abs(dy) < 0.01 && Math.abs(dx) < 0.01) dy = 1;
        else if (Math.abs(dy) < 0.01) dx = Math.sign(dx);
        const n = Math.hypot(dx, dy);
        const push = (minDistance - d) / 2;
        for (const [k, pin, dir] of [[i, a, -1], [j, b, 1]] as const) {
          if (frozen[k]) continue;
          const h = home[k]!;
          let next = { x: pin.x + dir * (dx / n) * push, y: pin.y + dir * (dy / n) * push };
          const off = Math.hypot(next.x - h.x, next.y - h.y);
          if (off > maxShift) next = { x: h.x + ((next.x - h.x) / off) * maxShift, y: h.y + ((next.y - h.y) / off) * maxShift };
          if (!onRegion(pin, next) || Math.hypot(next.x - pin.x, next.y - pin.y) < 0.05) continue;
          pin.x = next.x;
          pin.y = next.y;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return out.map((p) => ({ ...p, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
}

/** A callout label beside the figure: its flag's pin, the side, the label's centre line and the leader's points. */
export type Callout = { key: string; pin: MapPin; side: 'left' | 'right'; y: number; route: Point[] };

export type CalloutOptions = {
  /** One label's height and the least space between two (drawing units). */
  labelHeight: number;
  gap: number;
  /** The figure's height: labels stay inside it while they fit. */
  height: number;
  /** A pin's ring: leaders start at its edge and keep clear of other rings. */
  ring: number;
  /** Room between the figure's edge and the labels, where the leaders turn. */
  lead: number;
  /** Flags (pin groups) labelled elsewhere (the other view): numbered pins only here. */
  skip?: ReadonlySet<string>;
  /** Every label on one side (two figures side by side, labels outside them), else each on its best side. */
  only?: 'left' | 'right';
  /** Every pin drawn on the figure, labelled or not: leaders keep clear of them all (default: the pins given). */
  obstacles?: readonly MapPin[];
};

/**
 * Where the always-visible flag labels go (Luis, Nov 2026), in drawing units (the figure is FIGURE_WIDTH wide; labels
 * end at -lead on the left and start at FIGURE_WIDTH + lead on the right).
 * - One label per flag: a Both flag labels the pin on the side with fewer labels (or the nearer one, with `only`).
 * - A leader never passes through another pin: it leaves level from its pin when the way out is clear, else it first
 *   steps up or down to the nearest clear height (an elbow above or below the pins in the way). Each label takes the
 *   side where its way out is clear (and nearest), unless `only` sets the side.
 * - Labels on a side stack in their leaders' order, at least labelHeight + gap apart, inside the figure's height while
 *   they fit (`height` grows when they don't).
 * - A label moved off its leader's height turns in its own lane in the lead (higher labels outer when pushed down,
 *   lower ones outer when pushed up), so the leaders don't cross.
 */
export function calloutLayout(pins: readonly MapPin[], o: CalloutOptions): { callouts: Callout[]; height: number } {
  const named = pins.filter((p) => p.name && !(p.group && o.skip?.has(p.group)));
  const groups = new Map<string, MapPin[]>();
  for (const p of named) groups.set(p.group ?? p.key, [...(groups.get(p.group ?? p.key) ?? []), p]);
  const mid = FIGURE_WIDTH / 2;
  const clearance = o.ring + 2;
  const others = o.obstacles ?? pins;
  // The way out at height y from x to the figure's edge on a side, clear of every other pin's ring.
  const wayClear = (p: MapPin, side: 'left' | 'right', y: number) =>
    !others.some((q) => q !== p && Math.abs(q.y - y) < clearance && (side === 'left' ? q.x < p.x + clearance : q.x > p.x - clearance) && Math.abs(q.x - p.x) > 0.5);
  // The step up or down from the pin to y, clear of other pins.
  const hopClear = (p: MapPin, y: number) =>
    !others.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) > 0.5 && Math.abs(q.x - p.x) < clearance && q.y > Math.min(p.y, y) - clearance && q.y < Math.max(p.y, y) + clearance);
  /** The height the leader leaves at: the pin's own when clear, else the nearest clear one above or below. */
  const exitY = (p: MapPin, side: 'left' | 'right'): number | null => {
    if (wayClear(p, side, p.y)) return p.y;
    for (let d = 1; d <= o.ring * 5; d += 1) {
      for (const y of [p.y - d, p.y + d]) if (y > 0 && y < o.height && wayClear(p, side, y) && hopClear(p, y)) return y;
    }
    return null;
  };
  const sides: Record<'left' | 'right', { pin: MapPin; exit: number }[]> = { left: [], right: [] };
  const ordered = [...groups.values()].sort((a, b) => Math.min(...a.map((p) => p.y)) - Math.min(...b.map((p) => p.y)));
  for (const group of ordered) {
    const options = group.flatMap((p) => {
      const natural: 'left' | 'right' | null = p.x < mid - 0.5 ? 'left' : p.x > mid + 0.5 ? 'right' : null;
      return (o.only ? [o.only] : (['left', 'right'] as const)).map((side) => {
        const exit = exitY(p, side);
        // Lower is better: no clear way at all, an elbow, the far side, a busier side, a longer way out.
        const cost =
          (exit === null ? 100 : Math.abs(exit - p.y) > 0.5 ? 5 + Math.abs(exit - p.y) / 10 : 0) +
          (natural && natural !== side ? 4 : 0) +
          sides[side].length +
          (side === 'left' ? p.x : FIGURE_WIDTH - p.x) / 1000;
        return { p, side, exit: exit ?? p.y, cost };
      });
    });
    const best = options.sort((a, b) => a.cost - b.cost)[0]!;
    sides[best.side].push({ pin: best.p, exit: best.exit });
  }
  let total = o.height;
  const callouts: Callout[] = [];
  for (const side of ['left', 'right'] as const) {
    const list = sides[side].sort((a, b) => a.exit - b.exit || a.pin.x - b.pin.x);
    // A shared pin's label has a line per flag, so it is taller.
    const halves = list.map((l) => (o.labelHeight * (l.pin.lines?.length || 1)) / 2);
    const step = (i: number) => halves[i - 1]! + halves[i]! + o.gap;
    const ys = list.map((l) => l.exit);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i]!, i === 0 ? halves[0]! : ys[i - 1]! + step(i));
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i]!, i === ys.length - 1 ? o.height - halves[i]! : ys[i + 1]! - step(i + 1));
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i]!, i === 0 ? halves[0]! : ys[i - 1]! + step(i));
    if (ys.length) total = Math.max(total, ys[ys.length - 1]! + halves[ys.length - 1]!);
    // Lanes in the lead: 0 is outermost (next to the labels).
    const down = list.map((_, i) => i).filter((i) => ys[i]! > list[i]!.exit + 0.5);
    const up = list.map((_, i) => i).filter((i) => ys[i]! < list[i]!.exit - 0.5).reverse();
    const lanes = new Map<number, number>();
    down.forEach((i, n) => lanes.set(i, n));
    up.forEach((i, n) => lanes.set(i, n));
    const count = Math.max(down.length, up.length, 1);
    const sign = side === 'left' ? -1 : 1;
    const edge = side === 'left' ? 0 : FIGURE_WIDTH;
    const labelX = edge + sign * o.lead;
    list.forEach(({ pin, exit }, i) => {
      const y = ys[i]!;
      // Out of the ring level with the pin, or (an elbow) up or down out of it to the clear height first.
      const hop = Math.abs(exit - pin.y) > 0.5;
      const lead: Point[] = hop
        ? [{ x: pin.x, y: pin.y + Math.sign(exit - pin.y) * o.ring }, { x: pin.x, y: exit }]
        : [{ x: pin.x + sign * o.ring, y: pin.y }];
      const lane = lanes.get(i);
      let route: Point[];
      if (lane === undefined) route = [...lead, { x: labelX, y: exit }];
      else {
        // Outer lanes sit near the labels, inner ones near the figure, all inside the lead.
        const laneX = edge + sign * (o.lead * (0.8 - (0.6 * lane) / count));
        route = [...lead, { x: laneX, y: exit }, { x: laneX, y }, { x: labelX, y }];
      }
      callouts.push({ key: pin.group ?? pin.key, pin, side, y, route });
    });
  }
  return { callouts, height: total };
}

/**
 * The label units for a figure's pins (the coach site's labelled map): pins on one spot drawn as one ("2,3"), nudged
 * apart on their body parts, then one label per drawn shared pin (a line per flag) and one per other flag. A flag on
 * a shared pin is labelled only there, so every leader ends at the pin showing its number. Flags in `skip` (labelled
 * on the other view) get none; a shared pin is skipped when all its flags are.
 */
export function flagCalloutPins(pins: readonly MapPin[], view: BodyView, minDistance: number, skip?: ReadonlySet<string>): { drawn: MapPin[]; labels: MapPin[] } {
  const { drawn: merged, members } = mergeColocatedPins(pins);
  const drawn = separatePins(merged, minDistance, { view });
  const shared = drawn.filter((d) => (members.get(d.key)?.length ?? 0) > 1);
  const onShared = new Set(shared.flatMap((d) => members.get(d.key)!.map((m) => m.group ?? m.key)));
  const labels: MapPin[] = [];
  for (const d of drawn) {
    const list = members.get(d.key) ?? [d];
    if (list.length > 1) {
      const shown = list.filter((m) => !(m.group && skip?.has(m.group)));
      if (shown.length === 0) continue;
      labels.push({ ...d, group: `pin:${d.key}`, name: shown.map((m) => m.name ?? '').join('; '), lines: shown });
    } else if (!onShared.has(d.group ?? d.key) && !(d.group && skip?.has(d.group))) {
      labels.push(d);
    }
  }
  return { drawn, labels };
}
