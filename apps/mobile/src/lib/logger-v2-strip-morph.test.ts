import { describe, expect, it } from 'vitest';
import {
  bigBoxOpacity,
  bigBoxScaleX,
  bigContentOpacity,
  bigWidth,
  cardOpacity,
  cardX,
  evalRange,
  morphU,
  pinX,
  sideBoxScaleX,
  sideBoxScaleY,
  sideContentOpacity,
  slotCentre,
  stripOpacity,
  type MorphWays,
  type StripGeometry,
} from './logger-v2-strip-morph';

// The phone's strip (logger-v2-layout PHONE) on a 402 pt body.
const g: StripGeometry = { width: 402, card: 112, tab: 86, tabWidth: 72, gap: 9 };
const W = 402;
const both: MorphWays = { prev: true, next: true };

/** Everything one card of one layer draws, at the layer's raw u (what the native side computes). */
function card(ways: MorphWays, rest: -1 | 0 | 1, u: number, leftShown = true) {
  const m = evalRange(morphU(ways), u);
  const p = rest + m;
  const pin = evalRange(pinX(W), m);
  const screenX = u * W + pin + slotCentre(g, 0) + evalRange(cardX(g), p);
  return {
    p,
    screenX: Math.round(screenX * 100) / 100,
    opacity: evalRange(cardOpacity(leftShown), p) * evalRange(stripOpacity(ways), u),
    big: evalRange(bigContentOpacity, p),
    side: evalRange(sideContentOpacity, p),
  };
}

describe('strip gallery: geometry', () => {
  it('the big card fills the strip between the two tabs', () => {
    expect(bigWidth(g)).toBe(402 - 144 - 18);
    expect(slotCentre(g, -1)).toBe(36);
    expect(slotCentre(g, 0)).toBe(201);
    expect(slotCentre(g, 1)).toBe(366);
  });
  it('at rest every card is in its slot at its own size and content', () => {
    expect(card(both, 0, 0)).toMatchObject({ screenX: 201, opacity: 1, big: 1, side: 0 });
    expect(card(both, 1, 0)).toMatchObject({ screenX: 366, opacity: 1, big: 0, side: 1 });
    expect(card(both, -1, 0)).toMatchObject({ screenX: 36, opacity: 1, big: 0, side: 1 });
    expect(evalRange(sideBoxScaleX(g), 1)).toBe(1);
    expect(evalRange(bigBoxScaleX(g), 0)).toBe(1);
    expect(evalRange(bigBoxOpacity, 0)).toBe(1);
    expect(evalRange(bigBoxOpacity, 1)).toBe(0);
  });
});

describe('strip gallery: follows the finger (u is the layer offset in widths)', () => {
  it('dragging left: the next card slides in and grows, the big card shrinks out to the left slot', () => {
    const quarter = card(both, 1, -0.25);
    expect(quarter.screenX).toBeCloseTo(366 - 0.25 * (366 - 201));
    expect(evalRange(sideBoxScaleX(g), quarter.p)).toBeGreaterThan(1);
    expect(evalRange(sideBoxScaleY(g), quarter.p)).toBeGreaterThan(1);
    const big = card(both, 0, -0.25);
    expect(big.screenX).toBeCloseTo(201 - 0.25 * (201 - 36));
    expect(evalRange(bigBoxScaleX(g), big.p)).toBeLessThan(1);
    // A quarter of the way: still clearly the big card (the faces swap around half-way).
    expect(big.big).toBe(1);
    expect(card(both, 0, -0.5).big).toBeCloseTo(0.5);
    expect(card(both, 0, -0.7).big).toBe(0);
  });
  it('never washed out: outside the short swap one face is fully shown', () => {
    for (let p = -1; p <= 1.0001; p += 0.05) {
      const a = Math.abs(p);
      if (a > 0.4 && a < 0.6) continue;
      expect(Math.max(evalRange(bigContentOpacity, p), evalRange(sideContentOpacity, p))).toBeCloseTo(1);
    }
  });
  it('moving back and forth is the same picture for the same u (no hysteresis)', () => {
    for (const u of [-0.4, -0.1, 0, 0.1, 0.4]) expect(card(both, 1, u)).toEqual(card(both, 1, u));
  });
  it('the previous card falls off the far side and is gone by the hand-over', () => {
    expect(card(both, -1, -0.5).opacity).toBe(0);
    expect(card(both, -1, -0.25).opacity).toBeCloseTo(0.5);
  });
  it('no step that way (an end or out of the superset): no morph, the strip slides with its page', () => {
    const none: MorphWays = { prev: false, next: false };
    const c = card(none, 0, -0.1);
    expect(c.p).toBe(0);
    expect(c.screenX).toBeCloseTo(201 - 0.1 * W);
    expect(c.opacity).toBe(1);
    expect(card(none, 0, -0.9).opacity).toBe(1);
  });
});

describe('strip gallery: the two layers of a move draw the same picture (invisible hand-over)', () => {
  // Layer A (the step) at u, layer B (its next step) at u + 1. A's card N is B's own card; A's own card is B's card P.
  const pairs: [number, number][] = [
    [1, 0],
    [0, -1],
  ];
  for (const leftShown of [true, false]) {
    it(`same position, size, content and opacity on each card (${leftShown ? '3+' : '2'} exercises)`, () => {
      for (const u of [-0.5, -0.45, -0.3]) {
        for (const [inA, inB] of pairs) {
          const a = card(both, inA as 0 | 1, u, leftShown);
          const b = card(both, inB as 0 | -1, u + 1, leftShown);
          expect(a.p).toBeCloseTo(b.p);
          expect(a.screenX).toBeCloseTo(b.screenX);
          expect(a.big).toBeCloseTo(b.big);
          expect(a.side).toBeCloseTo(b.side);
          // Both drawn without their strip fade: the card itself looks the same.
          expect(evalRange(cardOpacity(leftShown), a.p)).toBeCloseTo(evalRange(cardOpacity(leftShown), b.p));
        }
      }
    });
  }
  it('exactly one strip shows either side of the hand-over', () => {
    expect(evalRange(stripOpacity(both), -0.49)).toBe(1);
    expect(evalRange(stripOpacity(both), 0.51)).toBe(0);
    expect(evalRange(stripOpacity(both), -0.6)).toBe(0);
    // A's u -0.6 is B's 0.4: B shows.
    expect(evalRange(stripOpacity(both), 0.4)).toBe(1);
  });
  it('a card at a far slot in one layer (not drawn in the other) is invisible', () => {
    expect(card(both, -1, -0.5).opacity).toBe(0); // A's P at the hand-over
    expect(evalRange(cardOpacity(true), 1.5)).toBe(0); // B's N at the hand-over
  });
  it('2-exercise superset: no left card at rest, and the big card fades as it reaches the left slot', () => {
    expect(evalRange(cardOpacity(false), -1)).toBe(0);
    expect(evalRange(cardOpacity(false), -0.5)).toBeCloseTo(0.5);
  });
  it('pinned: the strip stays on screen while the layer slides a whole width', () => {
    for (const u of [-1, -0.5, 0, 0.5, 1]) expect(u * W + evalRange(pinX(W), evalRange(morphU(both), u))).toBeCloseTo(0);
  });
});
