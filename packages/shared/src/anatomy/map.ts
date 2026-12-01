import { FIGURE_AREAS, FIGURE_MUSCLES, FIGURE_WIDTH, pinPoints, regionOnView, viewerLeftSide } from './figure';
import { BODY_AREAS, MUSCLE_GROUPS, bodyRegion, type BodyAreaId, type BodyRegionId, type BodySide, type BodyView, type MuscleId } from './muscles';
import { flagTitle } from './client-flags';
import type { ClientFlag } from './flags';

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
export type MapPin = { key: string; label: string; x: number; y: number; title?: string; name?: string };

/**
 * Numbered pins for flags on one view: flag n (1-based, in the order given) on each point of its region and side.
 * General flags (no region) and regions not on this view get none. Flags with a type also get a title.
 */
export function flagPins(flags: readonly (Pick<ClientFlag, 'id' | 'region' | 'side'> & { type?: ClientFlag['type'] })[], view: BodyView): MapPin[] {
  return flags.flatMap((f, i) => {
    if (f.region === null) return [];
    const name = f.type ? flagTitle({ region: f.region, side: f.side, type: f.type }) : null;
    const title = name ? { title: `${i + 1}. ${name}`, name } : {};
    return pinPoints(f.region, f.side, view).map((p, j) => ({ key: `${f.id}-${j}`, label: String(i + 1), x: p.x, y: p.y, ...title }));
  });
}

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

/** A shape's outline as points (its path's numbers in pairs, control points included: close enough for a tap). */
const outlineCache = new Map<string, Point[]>();
function outline(d: string): Point[] {
  const hit = outlineCache.get(d);
  if (hit) return hit;
  const n = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const pts: Point[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) pts.push({ x: n[i]!, y: n[i + 1]! });
  outlineCache.set(d, pts);
  return pts;
}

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
    if (inside(p, outline(d))) return { id, side: muscleSide(id), kind: 'muscle' };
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
  for (const [id, d] of shapes) consider({ id, side: muscleSide(id), kind: 'muscle' }, edgeDistance(p, outline(d)));
  return (best as { target: MapTarget } | null)?.target ?? null;
}

/** A callout label beside the figure: which pin, which side of the figure, and its centre line (drawing units). */
export type Callout = { key: string; pin: MapPin; side: 'left' | 'right'; y: number };

/**
 * Where the always-visible flag labels go (Luis, Nov 2026): each named pin gets a label outside the figure on the
 * viewer's side it sits on (a centre pin goes to the side with fewer), as near its pin's height as it can be. Labels on
 * a side keep their pins' top-to-bottom order and never overlap, so the leader lines never cross. All in drawing units
 * (the figure is FIGURE_WIDTH wide); `height` grows past the figure when there are too many labels to fit.
 */
export function calloutLayout(pins: readonly MapPin[], { labelHeight, gap, height }: { labelHeight: number; gap: number; height: number }): { callouts: Callout[]; height: number } {
  const sides: Record<'left' | 'right', MapPin[]> = { left: [], right: [] };
  const mid = FIGURE_WIDTH / 2;
  for (const p of [...pins].filter((p) => p.name).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const side = p.x < mid ? 'left' : p.x > mid ? 'right' : sides.left.length <= sides.right.length ? 'left' : 'right';
    sides[side].push(p);
  }
  const step = labelHeight + gap;
  const half = labelHeight / 2;
  let total = height;
  const callouts: Callout[] = [];
  for (const side of ['left', 'right'] as const) {
    const list = sides[side];
    const ys = list.map((p) => p.y);
    // Down: each label at least a step below the one above. Up: back inside the figure's height where there is room.
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i]!, i === 0 ? half : ys[i - 1]! + step);
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i]!, i === ys.length - 1 ? height - half : ys[i + 1]! - step);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i]!, i === 0 ? half : ys[i - 1]! + step);
    if (ys.length) total = Math.max(total, ys[ys.length - 1]! + half);
    list.forEach((pin, i) => callouts.push({ key: pin.key, pin, side, y: ys[i]! }));
  }
  return { callouts, height: total };
}
