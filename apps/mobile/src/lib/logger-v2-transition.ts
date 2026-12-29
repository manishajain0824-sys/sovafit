// Logger v2's step transition (owner, 1 Dec 2026: "isn't smooth"; the mock-up's anim-r / anim-l, made pager-like).
// Pure, so tested; logger-v2-pages.tsx draws exactly this (it only turns these numbers into Animated interpolations).
//
// The steps on screen are LAYERS, side by side like pages: each has an integer `slot` (its place, in body widths,
// relative to the step being moved to) and the whole row is shifted by one animated offset `t` (in widths) plus the
// finger (`drag`, in points):  x = (slot + t) · width + drag.  A move animates t to 0 with an ease-out.
// - Next / Prev: the shown step is at slot 0; the new one is placed beside it (slot ±1) and t starts at ∓1.
// - A swipe: the neighbours are drawn beside the step while the finger drags (no blank side); on release the move
//   carries on from exactly where the finger left everything.
// - A move that interrupts a move (Next twice, Next then a swipe, a tap during a spring-back): every layer's position
//   NOW (the animated values read back from the native side when stopped) becomes the start of the new move. The step
//   still coming in keeps coming in, the one shown mid-move becomes the outgoing one: nothing snaps.
// - Reduce Motion: no movement; each layer fades from its opacity now to 1 (the new step) or 0 (the others).

/** A full move (Next / Prev, or a swipe let go at the start). Owner, 2 Dec 2026: 240 / 120 ms read as a jump ("no animation"). */
export const STEP_MS = 380;
/** The shortest move (the rest of a long swipe). */
export const STEP_MIN_MS = 260;
/** The longest move (an interrupted move that has more than one width to cover). */
export const STEP_MAX_MS = 520;
/** Reduce Motion: the cross-fade. */
export const FADE_MS = 180;
/** At an end (no step that way) the body only gives a little. */
export const EDGE_RESISTANCE = 0.25;

/** One step on screen during a move. `fadeFrom` / `fadeTo`: its opacity at the start and end (Reduce Motion). */
export type Layer<K = string> = { key: K; slot: number; fadeFrom: number; fadeTo: number };

/** A move in progress (or settled: t0 0, one layer). `startedAt` / `ms` let the position now be worked out. */
export type Scene<K = string> = { layers: Layer<K>[]; t0: number; startedAt: number; ms: number; reduce: boolean };

/** Ease-out cubic, as the component's timing uses. */
export const easeOut = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/** How far through its move a scene is at `now` (0 → 1). */
export function sceneProgress(scene: Pick<Scene, 'startedAt' | 'ms'>, now: number): number {
  if (scene.ms <= 0) return 1;
  return easeOut((now - scene.startedAt) / scene.ms);
}

/** The row's shift at `now` (in widths): t0 at the start, 0 at the end. */
export function shiftAt(scene: Pick<Scene, 't0' | 'startedAt' | 'ms'>, now: number): number {
  return scene.t0 * (1 - sceneProgress(scene, now));
}

/** A layer's x (points) for a shift `t` and the finger's `drag`. */
export function layerX(slot: number, t: number, width: number, drag = 0): number {
  return (slot + t) * width + drag;
}

/** The two ends of a layer's x as the shift goes t0 → 0 (the component's interpolation output range). */
export function layerXRange(slot: number, t0: number, width: number): [number, number] {
  return [layerX(slot, t0, width), layerX(slot, 0, width)];
}

/** A layer's opacity at progress `p` (0 → 1). */
export function layerOpacity(layer: Pick<Layer, 'fadeFrom' | 'fadeTo'>, p: number): number {
  return layer.fadeFrom + (layer.fadeTo - layer.fadeFrom) * Math.min(1, Math.max(0, p));
}

/** A settled scene: one step, at rest. */
export function settled<K>(key: K): Scene<K> {
  return { layers: [{ key, slot: 0, fadeFrom: 1, fadeTo: 1 }], t0: 0, startedAt: 0, ms: 0, reduce: false };
}

/** While a finger drags a settled step: its neighbours beside it (slot -1 before, +1 after), so no side is blank. */
export function withPeeks<K>(scene: Scene<K>, prev: K | null, next: K | null): Scene<K> {
  const target = scene.layers.find((l) => l.slot === 0);
  if (!target || scene.t0 !== 0) return scene;
  const peek = (key: K, slot: number): Layer<K> => ({ key, slot, fadeFrom: 1, fadeTo: 1 });
  return { ...scene, layers: [...(prev !== null ? [peek(prev, -1)] : []), target, ...(next !== null ? [peek(next, 1)] : [])] };
}

/** How long a move of `distance` widths takes (Reduce Motion: the cross-fade). */
export function moveMs(distance: number, reduce: boolean): number {
  if (reduce) return FADE_MS;
  return Math.min(STEP_MAX_MS, Math.max(STEP_MIN_MS, Math.round(STEP_MS * Math.abs(distance))));
}

/** Where a scene is now: its shift (widths) and its fade progress (0 → 1), as read from the animated values. */
export type ScenePosition = { t: number; p: number };

/** A scene's position at a time (for tests and estimates; the screen reads the real values back). */
export function positionAt(scene: Pick<Scene, 't0' | 'startedAt' | 'ms'>, now: number): ScenePosition {
  return { t: shiftAt(scene, now), p: sceneProgress(scene, now) };
}

/**
 * The next move: from the scene where it is now (`at`: mid-move or settled; the finger or a spring-back at `drag`), to
 * `targetKey`, which is `dir` (1 next, -1 previous) from the step shown. Every layer starts exactly where it is; the
 * target ends at slot 0. A target already on screen (a peek, or the step going out) is reused, not drawn again.
 */
export function startMove<K>(
  scene: Scene<K>,
  at: ScenePosition,
  drag: number,
  targetKey: K,
  dir: 1 | -1,
  width: number,
  reduce: boolean,
  now = 0,
  same: (a: K, b: K) => boolean = (a, b) => a === b,
): Scene<K> {
  const { t, p } = at;
  const w = width > 0 ? width : 1;
  const xNow = (l: Layer<K>) => (reduce ? 0 : layerX(l.slot, t, w, drag));
  const shown = scene.layers.find((l) => l.slot === 0) ?? scene.layers[0];
  const existing = scene.layers.find((l) => same(l.key, targetKey));
  const xTarget = existing ? xNow(existing) : shown ? xNow(shown) + (reduce ? 0 : dir * w) : dir * w;
  const t0 = reduce ? 0 : xTarget / w;
  const layers: Layer<K>[] = [];
  for (const l of scene.layers) {
    const isTarget = existing !== undefined && l === existing;
    const slot = reduce ? (isTarget ? 0 : 1) : Math.round((xNow(l) - xTarget) / w);
    const opacityNow = scene.reduce ? layerOpacity(l, p) : 1;
    // Keep what is on screen or right beside the target; anything further is off screen for the whole move.
    if (!isTarget && Math.abs(slot + t0) >= 1 && Math.abs(slot) >= 2) continue;
    if (!isTarget && reduce && opacityNow <= 0) continue;
    layers.push({ key: l.key, slot: isTarget ? 0 : slot === 0 ? -dir : slot, fadeFrom: reduce ? opacityNow : 1, fadeTo: reduce ? (isTarget ? 1 : 0) : 1 });
  }
  if (!existing) layers.push({ key: targetKey, slot: 0, fadeFrom: reduce ? 0 : 1, fadeTo: 1 });
  return { layers, t0, startedAt: now, ms: moveMs(t0, reduce), reduce };
}

/**
 * The layers as drawn, the shown step last (on top): it draws `at`, the step as the log has it now. A sync or an edit
 * in the middle of a move can make `at` the step another layer holds: that layer is left out, as two children with one
 * React key can leave one of them on screen for good.
 */
export function drawnLayers<K>(scene: Scene<K>, at: K, same: (a: K, b: K) => boolean): Array<{ layer: Layer<K>; stop: K; live: boolean }> {
  return [...scene.layers]
    .sort((x, y) => (x.slot === 0 ? 1 : 0) - (y.slot === 0 ? 1 : 0))
    .map((layer) => ({ layer, stop: layer.slot === 0 ? at : layer.key, live: layer.slot === 0 }))
    .filter((d) => d.live || !same(d.stop, at));
}

/** When a move ends: only the target stays. */
export function finish<K>(scene: Scene<K>): Scene<K> {
  const target = scene.layers.find((l) => l.slot === 0);
  return target ? { ...settled(target.key), layers: [{ ...target, fadeFrom: 1, fadeTo: 1 }] } : scene;
}

/** How far along a swipe's release is (kept for the swipe threshold maths): the finger's distance over the width. */
export function startProgress(dx: number, width: number): number {
  if (width <= 0) return 0;
  return Math.min(0.9, Math.max(0, Math.abs(dx) / width));
}

/** Where the body sits under the finger: with it, or only a little at an end (no step that way). */
export function dragOffset(dx: number, hasPrev: boolean, hasNext: boolean): number {
  if (dx > 0 && !hasPrev) return dx * EDGE_RESISTANCE;
  if (dx < 0 && !hasNext) return dx * EDGE_RESISTANCE;
  return dx;
}
