import type { BodyAreaId, BodyRegionId, BodySide, BodyView, MuscleId } from './muscles';
import { bodyRegion } from './muscles';
import { BACK_MUSCLE_PATHS, BODY_SILHOUETTES, FRONT_MUSCLE_PATHS, MUSCLE_MAP_WIDTH, type MovekitMuscle } from './movekit-paths';

/**
 * The body map's drawing, as plain data (SVG path strings in a 200 × 420 box), so the coach website and the client
 * app draw the same figure. The art is MoveKit's (movekit-paths.ts, MIT, see THIRD_PARTY_NOTICES.md), the one source
 * of the paths: it is drawn in a 240 × 520 box and scaled here into the box the map code and its tap and pin maths
 * were built on, so the figure changed and the map's coordinates did not.
 *
 * Every shape is the viewer's left half (x < 100) and is mirrored (x → 200 − x) for the other half. On the front
 * view the viewer's left is the client's RIGHT; on the back view it is the client's LEFT.
 */

export const FIGURE_WIDTH = 200;
export const FIGURE_HEIGHT = 420;

/** MoveKit's box → ours: uniform scale (a little under the full height, so the L / R letters fit below the feet), centred. */
const SCALE = 0.77;
const DX = FIGURE_WIDTH / 2 - (MUSCLE_MAP_WIDTH / 2) * SCALE;

const round = (v: number) => String(+v.toFixed(2));

/** Scales a MoveKit path (absolute M, L, C, Q and Z only: every number pair is a point) into the figure's box. */
function scalePath(d: string): string {
  let i = 0;
  return d.replace(/-?\d*\.?\d+/g, (n) => round(i++ % 2 === 0 ? parseFloat(n) * SCALE + DX : parseFloat(n) * SCALE));
}

const joined = (paths: readonly string[]) => scalePath(paths.join(' '));

/** The whole body, both halves in one outline (so a region is clipped to it once), the head, ears and fine lines. */
export const FIGURE_BODY: Record<BodyView, { body: string; head: string; ears: readonly string[]; accents: readonly string[] }> = {
  front: scaleSilhouette('front'),
  back: scaleSilhouette('back'),
};

function scaleSilhouette(view: BodyView) {
  const s = BODY_SILHOUETTES[view];
  return { body: scalePath(s.body), head: scalePath(s.head), ears: s.ears.map(scalePath), accents: s.accents.map(scalePath) };
}

/** A MoveKit muscle's viewer's-left paths: the art lists every shape's left piece (x < 120) and its mirror twin. */
const leftOf = (art: Partial<Record<MovekitMuscle, readonly string[]>>, name: MovekitMuscle, only?: readonly number[]): string[] => {
  const all = art[name] ?? [];
  return (only ?? all.map((_, i) => i)).map((i) => all[i]!).filter((d) => Math.max(...(d.match(/-?\d+(\.\d+)?/g) ?? ['0']).filter((_, k) => k % 2 === 0).map(Number)) <= 120);
};

/*
 * MoveKit draws fewer muscles than the map has regions, so a few regions are cut from one of its shapes or drawn to
 * its geometry (all in MoveKit's 240 × 520 box, viewer's left half):
 * - upper and mid / lower traps: the back trapezius, cut along a line across the shoulders.
 * - glute medius and max: the back glute, the upper-outer lobe and the rest.
 * - hip flexors and TFL: not in MoveKit; a band down the front of the hip, and the outer hip, drawn over the oblique.
 */
const FRONT: Partial<Record<MuscleId, string>> = {
  neck: joined(leftOf(FRONT_MUSCLE_PATHS, 'Neck')),
  chest: joined(leftOf(FRONT_MUSCLE_PATHS, 'Chest')),
  shoulders: joined(leftOf(FRONT_MUSCLE_PATHS, 'Shoulders')),
  biceps: joined(leftOf(FRONT_MUSCLE_PATHS, 'Biceps')),
  forearms: joined(leftOf(FRONT_MUSCLE_PATHS, 'Forearms')),
  abs: joined(leftOf(FRONT_MUSCLE_PATHS, 'Core', [0, 2, 4, 6])),
  obliques: joined(leftOf(FRONT_MUSCLE_PATHS, 'Core', [8])),
  tfl: joined(['M75 232 C79.5 230 84 233 86 239 C86 246 84.5 252 82 258 C78 256 74.5 252 73.5 246 C73 241 73.5 236 75 232 Z']),
  hip_flexors: joined(['M86 238 C91 236 96 240 100 246 C103 250 106 255 108 260 C105 259 101 258 99.5 259 C96 252 91 246 86 243 Z']),
  adductors: joined(leftOf(FRONT_MUSCLE_PATHS, 'Adductors')),
  quads: joined(leftOf(FRONT_MUSCLE_PATHS, 'Quadriceps')),
  shins: joined(leftOf(FRONT_MUSCLE_PATHS, 'Tibialis')),
  calves: joined(leftOf(FRONT_MUSCLE_PATHS, 'Calves')),
};

const BACK: Partial<Record<MuscleId, string>> = {
  neck: joined(leftOf(BACK_MUSCLE_PATHS, 'Neck')),
  upper_traps: joined(['M118.5 88 C114 88 109.5 88.5 106.5 89.5 C98 96 88 101 78.5 103.5 C92 108 106 108 118.5 106 Z']),
  mid_lower_traps: joined(['M118.5 106 C106 108 92 108 78.5 103.5 C84 112 92 121.5 99.5 131 C105 145 111.5 165 118.5 182 Z']),
  rotator_cuff: joined(leftOf(BACK_MUSCLE_PATHS, 'Back', [0])),
  shoulders: joined(leftOf(BACK_MUSCLE_PATHS, 'Shoulders')),
  lats: joined(leftOf(BACK_MUSCLE_PATHS, 'Back', [2])),
  triceps: joined(leftOf(BACK_MUSCLE_PATHS, 'Triceps')),
  forearms: joined(leftOf(BACK_MUSCLE_PATHS, 'Forearms')),
  lower_back: joined(leftOf(BACK_MUSCLE_PATHS, 'Lower Back')),
  glute_max: joined(['M72.6 258 C74 262 79 263 86 261 C97 255 104 245 106 233.5 C110 234.5 114.5 235.5 118.2 236.5 C118.4 246 118.4 260 118.2 274.5 C116.5 286.5 109.5 293.5 98.5 293.5 C85.5 293.5 76 287 73.5 274.5 C72.9 268 72.6 263 72.6 258 Z']),
  glute_medius: joined(['M78 228.5 C88 229 98 231 106 233.5 C104 245 97 255 86 261 C79 263 74 262 72.6 258 C72.5 246 74.5 236 78 228.5 Z']),
  hamstrings: joined(leftOf(BACK_MUSCLE_PATHS, 'Hamstrings')),
  calves: joined(leftOf(BACK_MUSCLE_PATHS, 'Calves')),
};

/** Muscle shapes per view, viewer's left half, in drawing order (a later shape is drawn, and hit, on top of an earlier one). */
export const FIGURE_MUSCLES: Record<BodyView, Partial<Record<MuscleId, string>>> = {
  front: orderedLike(FRONT, ['neck', 'chest', 'shoulders', 'biceps', 'forearms', 'abs', 'obliques', 'adductors', 'quads', 'shins', 'calves', 'hip_flexors', 'tfl']),
  back: orderedLike(BACK, ['neck', 'upper_traps', 'rotator_cuff', 'mid_lower_traps', 'lats', 'shoulders', 'triceps', 'forearms', 'lower_back', 'glute_max', 'glute_medius', 'hamstrings', 'calves']),
};

function orderedLike(shapes: Partial<Record<MuscleId, string>>, order: readonly MuscleId[]): Partial<Record<MuscleId, string>> {
  return Object.fromEntries(order.map((id) => [id, shapes[id]!]));
}

/** MoveKit shapes that are no region (the front trapezius): drawn like a region at rest, but never tapped or pinned. */
export const FIGURE_NEUTRAL: Record<BodyView, readonly string[]> = {
  front: leftOf(FRONT_MUSCLE_PATHS, 'Trapezius').map(scalePath),
  back: [],
};

/** A point in MoveKit's box, in ours. */
const point = (x: number, y: number) => ({ x: +round(x * SCALE + DX), y: +round(y * SCALE) });
const area = (x: number, y: number, r: number) => ({ ...point(x, y), r: +round(r * SCALE) });

/** Body areas (joints) on both views: a small round tap area, viewer's left half, set on MoveKit's elbow, wrist, hip, knee, ankle and foot. */
export const FIGURE_AREAS: Record<BodyAreaId, { x: number; y: number; r: number }> = {
  elbow: area(49, 204, 10),
  wrist: area(30, 285, 9),
  hip: area(78, 258, 10),
  knee: area(93, 380, 12),
  ankle: area(91, 479, 10),
  foot: area(87, 498, 9),
};

/** The average of a path's points: where a pin or a tick sits on a region. */
export function pathCentre(d: string): { x: number; y: number } {
  const n = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  let sx = 0;
  let sy = 0;
  let c = 0;
  for (let i = 0; i + 1 < n.length; i += 2) {
    sx += n[i]!;
    sy += n[i + 1]!;
    c++;
  }
  return c === 0 ? { x: 0, y: 0 } : { x: sx / c, y: sy / c };
}

/** The centre of a path's bounding box (curves sampled; what a browser's getBBox centres on, and so where a click on a shape lands). Absolute M / L / C / Z paths. */
export function pathBoxCentre(d: string): { x: number; y: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  let cur = { x: 0, y: 0 };
  for (const [, cmd, args] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const n = (args ?? '').match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
    if (cmd === 'M' || cmd === 'L') {
      for (let i = 0; i + 1 < n.length; i += 2) {
        cur = { x: n[i]!, y: n[i + 1]! };
        xs.push(cur.x);
        ys.push(cur.y);
      }
    } else if (cmd === 'C') {
      for (let i = 0; i + 5 < n.length; i += 6) {
        const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6) as [number, number, number, number, number, number];
        for (let t = 0.05; t <= 1.0001; t += 0.05) {
          const u = 1 - t;
          xs.push(u * u * u * cur.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3);
          ys.push(u * u * u * cur.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
        }
        cur = { x: x3, y: y3 };
      }
    }
  }
  return xs.length === 0 ? { x: 0, y: 0 } : { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Every muscle also answers a tap in a small round pad at its bounding-box centre (radius in drawing units), so a
 * click that lands on the box centre (Playwright, a screen reader's activate) always reaches the muscle even where the
 * shape is concave there (the calf, the abs) or another shape lies over it. Drawn and hit-tested like the shape.
 */
export const FIGURE_HIT_PAD = 4;

/**
 * Where a muscle's pin sits when its shape's average point reads wrong (viewer's left half; mirrored like the shapes).
 * - adductors: the shape hugs the midline at the crotch, so its average put the pin on the groin (owner, Dec 2026).
 *   The pin sits on the inner thigh instead, low enough to clear the groin, and far enough out that the phone's
 *   numbered ring (about 14.6 drawing units at the narrowest figure, 206 pt) stays off the midline.
 * - tfl: its average fell inside the hip's tap area, on top of a hip pin; the upper TFL keeps the two apart.
 * - upper_traps: down and out a little, so its ring clears the (moved) back neck pin.
 * - mid_lower_traps: its average sat high and out, ringing into the rotator cuff's pin; between the shoulder blades,
 *   nearer the spine, is where the muscle is and keeps the two apart (and a Both pair apart across the spine).
 *
 * An anchor need not hit-test as its own region (the adductor and neck shapes are too thin for a whole ring): taps
 * on a drawn pin go to the pin first (map.ts pinOrRegionAt), and separatePins lets anchored pins move.
 */
export const PIN_ANCHOR: Partial<Record<BodyView, Partial<Record<MuscleId, { x: number; y: number }>>>> = {
  front: {
    adductors: point(95, 300),
    tfl: point(79, 236),
  },
  back: {
    upper_traps: point(95, 99),
    mid_lower_traps: point(107, 150),
  },
};

/** True when a region's pin on a view sits at a PIN_ANCHOR spot rather than its shape's average. */
export const hasPinAnchor = (id: BodyRegionId, view: BodyView): boolean => PIN_ANCHOR[view]?.[id as MuscleId] !== undefined;

/** The client's side drawn on the viewer's left half of a view. */
export const viewerLeftSide = (view: BodyView): BodySide => (view === 'front' ? 'R' : 'L');

/** True when the client's `side` is drawn mirrored (the viewer's right half) on this view. */
export const isMirrored = (view: BodyView, side: BodySide): boolean => side !== viewerLeftSide(view);

/** Whether a region is drawn (or can be tapped) on a view. */
export function regionOnView(id: BodyRegionId, view: BodyView): boolean {
  const r = bodyRegion(id);
  if (!r) return false;
  return r.kind === 'area' ? true : FIGURE_MUSCLES[view][id as MuscleId] !== undefined;
}

/**
 * Where a pin goes for a region on a view: one point per side, or one in the middle (x = 100) for 'centre'.
 * Empty when the region is not on that view.
 */
export function pinPoints(id: BodyRegionId, side: BodySide | 'both' | 'centre', view: BodyView): { x: number; y: number }[] {
  if (!regionOnView(id, view)) return [];
  const r = bodyRegion(id)!;
  const base =
    r.kind === 'area'
      ? FIGURE_AREAS[id as BodyAreaId]
      : (PIN_ANCHOR[view]?.[id as MuscleId] ?? pathCentre(FIGURE_MUSCLES[view][id as MuscleId]!));
  const at = (s: BodySide) => ({ x: isMirrored(view, s) ? FIGURE_WIDTH - base.x : base.x, y: base.y });
  if (side === 'centre') return r.midline || r.sides === 'none' ? [{ x: FIGURE_WIDTH / 2, y: base.y }] : [at('L'), at('R')];
  if (side === 'both') return [at('L'), at('R')];
  return [at(side)];
}
