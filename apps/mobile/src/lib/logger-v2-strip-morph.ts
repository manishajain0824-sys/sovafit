// Logger v2: the superset strip as a gallery (owner, 2 Dec 2026: "add animation when I swipe a tile ... like a gallery,
// if I hold I can play with it"). Pure, so tested; exercise-strip.tsx only turns these ranges into Animated
// interpolations (native driver: translate, scale and opacity only).
//
// It rides on the step transition (logger-v2-transition.ts), no second gesture: each step layer is at x = u · width
// (u in body widths: 0 shown, -1 one step left, +1 one step right; the finger, Next / Prev, auto-advance and taps all
// move it). Inside a layer the strip is PINNED to the screen (it counter-moves by -x) and its cards slide between the
// strip's slots instead: the card coming in grows into the big card, the big card shrinks into the opposite side slot.
//
// The two layers of a move draw the same picture at every moment (layer A at u, its neighbour B at u + 1), so only the
// one nearer the centre shows its strip (|u| <= 1/2) and the hand-over is invisible. That needs:
// - each card drawn from its slot position p = restSlot + u (P -1, the step's own card 0, N +1), the same function in
//   either layer; a card carries both its side-card and its big-card content and cross-fades between them;
// - a card two slots out (|p| >= 1.5) fully faded, so neither layer needs cards the other doesn't draw;
// - the left slot empty on a 2-exercise superset (the mock-up: only the next card), in both layers.
// Pinning (and the morph) only happens towards a neighbour that is the SAME superset's next / previous step and is the
// layer actually drawn beside it; anything else (out of the superset, a far jump) is today's plain page slide.

/** A piecewise-linear map, as Animated's interpolate takes it. */
export type Range = { inputRange: number[]; outputRange: number[]; extrapolate: 'clamp' | 'extend' };

/** Evaluates a Range (what the native side does with it; for tests and static values). */
export function evalRange(r: Range, x: number): number {
  const { inputRange: i, outputRange: o } = r;
  const n = i.length;
  let k = 0;
  if (x <= i[0]) k = 0;
  else if (x >= i[n - 1]) k = n - 2;
  else while (k < n - 2 && x > i[k + 1]) k += 1;
  const a = i[k];
  const b = i[k + 1];
  if (r.extrapolate === 'clamp') {
    if (x <= i[0]) return o[0];
    if (x >= i[n - 1]) return o[n - 1];
  }
  const f = b === a ? 0 : (x - a) / (b - a);
  return o[k] + (o[k + 1] - o[k]) * f;
}

/** Which ways the strip morphs: towards the previous / next step of the same superset (drawn beside it). */
export type MorphWays = { prev: boolean; next: boolean };

/** The strip's layer offset u (widths) as the morph uses it: 0 towards a side that doesn't morph. */
export function morphU(ways: MorphWays): Range {
  return { inputRange: [-1, 0, 1], outputRange: [ways.next ? -1 : 0, 0, ways.prev ? 1 : 0], extrapolate: 'extend' };
}

/** The strip's counter-move (points), from the morph's u: it stays put on screen while its layer slides. */
export function pinX(bodyWidth: number): Range {
  return { inputRange: [-1, 1], outputRange: [bodyWidth, -bodyWidth], extrapolate: 'extend' };
}

/** Hand-over: a pinned strip shows only while its layer is the nearer one (|u| <= 1/2), from the raw u. */
export const HANDOVER = 0.5;
export function stripOpacity(ways: MorphWays): Range {
  const e = 0.001;
  return {
    inputRange: [-HANDOVER - e, -HANDOVER, HANDOVER, HANDOVER + e],
    outputRange: [ways.next ? 0 : 1, 1, 1, ways.prev ? 0 : 1],
    extrapolate: 'clamp',
  };
}

/** The strip's sizes the morph needs (logger-v2-layout's StripSizes) and its measured width. */
export type StripGeometry = { width: number; card: number; tab: number; tabWidth: number; gap: number };

/** The big card's width: the strip less a side slot and a gap each side. */
export const bigWidth = (g: StripGeometry) => Math.max(1, g.width - 2 * g.tabWidth - 2 * g.gap);

/** A card's centre x for a slot -2 … 2 (far left, left tab, big card, right tab, far right). */
export function slotCentre(g: StripGeometry, slot: -2 | -1 | 0 | 1 | 2): number {
  const c = { [-2]: -g.tabWidth / 2 - g.gap, [-1]: g.tabWidth / 2, 0: g.width / 2, 1: g.width - g.tabWidth / 2, 2: g.width + g.tabWidth / 2 + g.gap };
  return c[slot];
}

/** Every card is laid out at the big card's box; this moves it to slot position p (points, from the centre). */
export function cardX(g: StripGeometry): Range {
  const c0 = slotCentre(g, 0);
  return { inputRange: [-2, -1, 0, 1, 2], outputRange: ([-2, -1, 0, 1, 2] as const).map((s) => slotCentre(g, s) - c0), extrapolate: 'clamp' };
}

/** How much of the big card a card is at slot position p: 1 in the centre, 0 at a side slot or further. */
export function bigness(p: number): number {
  return Math.max(0, 1 - Math.abs(p));
}

const around = (side: number, centre: number): Range => ({ inputRange: [-1, 0, 1], outputRange: [side, centre, side], extrapolate: 'clamp' });

/** The side card's box (laid out at the tab's size) grows into the big card's box: its x and y scale. */
export const sideBoxScaleX = (g: StripGeometry) => around(1, bigWidth(g) / g.tabWidth);
export const sideBoxScaleY = (g: StripGeometry) => around(1, g.card / g.tab);
/** The big card's box (laid out at its own size) shrinks into a tab's box. */
export const bigBoxScaleX = (g: StripGeometry) => around(g.tabWidth / bigWidth(g), 1);
export const bigBoxScaleY = (g: StripGeometry) => around(g.tab / g.card, 1);
/** The contents scale evenly (no squashed type): by the boxes' height change. */
export const bigContentScale = (g: StripGeometry) => around(g.tab / g.card, 1);
export const sideContentScale = (g: StripGeometry) => around(1, g.card / g.tab);
/**
 * Big face (and box) vs side face: a quick swap around half-way (between 40 % and 60 % of the way to a side slot), so
 * a card is always clearly one or the other while it grows or shrinks. A slow linear cross-fade left both faces at
 * half strength for most of the move and the strip looked washed out (simulator check, 2 Dec).
 */
export const SWAP_FROM = 0.4;
export const SWAP_TO = 0.6;
const bigWindow: Range = { inputRange: [-SWAP_TO, -SWAP_FROM, SWAP_FROM, SWAP_TO], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' };
/** The big box over the side box: opaque near the centre, gone towards a side slot. */
export const bigBoxOpacity: Range = bigWindow;
export const bigContentOpacity: Range = bigWindow;
export const sideContentOpacity: Range = { inputRange: [-SWAP_TO, -SWAP_FROM, SWAP_FROM, SWAP_TO], outputRange: [1, 0, 0, 1], extrapolate: 'clamp' };

/**
 * A whole card's opacity at slot position p: shown in the centre; at the left slot only when the strip has a left card
 * (3 or more exercises; `leftShown`), at the right slot always; gone two slots out (faded by 1.5, the hand-over).
 */
export function cardOpacity(leftShown: boolean): Range {
  return { inputRange: [-1.5, -1, 0, 1, 1.5], outputRange: [0, leftShown ? 1 : 0, 1, 1, 0], extrapolate: 'clamp' };
}
