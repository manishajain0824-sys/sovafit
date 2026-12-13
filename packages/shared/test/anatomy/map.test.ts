import { describe, expect, it } from 'vitest';
import { FIGURE_AREAS, calloutLayout, flagCalloutPins, flagLabel, flagLabelText, mergeColocatedPins, separatePins, flagMapLabels, flagNumbersOn, flagPins, hitTarget, mapTargets, pathCentre, FIGURE_MUSCLES, regionKey, type ClientFlag, BODY_REGIONS, bodyRegion, pinOrRegionAt, regionOnView } from '../../src/index';

// The body map's tap targets and pins, shared by the coach website and the client app (moved from
// apps/web/src/components/body-map/state.ts so both draw and hit-test the same way).

describe('map targets', () => {
  it('keys a region side, or the whole region for a one-piece one', () => {
    expect(regionKey('abs', 'none')).toBe('abs');
    expect(regionKey('tfl', 'R')).toBe('tfl.R');
  });

  it('lists tappable regions per view: front muscles, back muscles, joints only when asked', () => {
    const front = mapTargets('front', false);
    expect(front[0]).toEqual({ id: 'neck', side: 'R', kind: 'muscle' });
    expect(front.find((t) => t.id === 'abs')).toEqual({ id: 'abs', side: 'none', kind: 'muscle' });
    expect(front.some((t) => t.id === 'glute_medius')).toBe(false);
    expect(front.some((t) => t.kind === 'area')).toBe(false);
    const back = mapTargets('back', true);
    expect(back[0]).toEqual({ id: 'neck', side: 'L', kind: 'muscle' });
    expect(back.filter((t) => t.id === 'knee')).toHaveLength(2);
  });
});

describe('flag pins', () => {
  const f = (id: string, region: ClientFlag['region'], side: ClientFlag['side']) => ({ id, region, side });

  it('numbers flag pins in list order, one per point, and skips General flags', () => {
    const flags = [f('a', 'neck', 'centre'), f('g', null, 'centre'), f('b', 'knee', 'L')];
    const front = flagPins(flags, 'front');
    expect(front.map((p) => p.label)).toEqual(['1', '3']);
    expect(front[0]!.x).toBe(100);
    expect(front[1]).toMatchObject({ x: 200 - FIGURE_AREAS.knee.x, y: FIGURE_AREAS.knee.y });
    expect(flagPins([f('c', 'glute_medius', 'both')], 'back')).toHaveLength(2);
    expect(flagPins([f('c', 'glute_medius', 'both')], 'front')).toHaveLength(0);
  });

  it('titles each pin with the flag ("1. Right shoulder · Pain") when its type is known', () => {
    const flags = [
      { id: 'a', region: 'shoulders', side: 'R', type: 'pain' },
      { id: 'b', region: 'knee', side: 'L', type: 'pain' },
      { id: 'c', region: 'glute_medius', side: 'both', type: 'limitation' },
    ] as const;
    const front = flagPins(flags, 'front');
    expect(front.map((p) => p.title)).toEqual(['1. Right shoulder · Pain', '2. Left knee · Pain']);
    expect(front[0]!.name).toBe('Right shoulder · Pain');
    // The short label keeps the side as a letter and the type; only the body part may be cut.
    expect(front.map((p) => flagLabelText(p.short!))).toEqual(['R shoulder · Pain', 'L knee · Pain']);
    expect(front[0]!.short).toEqual({ side: 'R', part: 'shoulder', type: 'Pain' });
    expect(flagLabelText(flagLabel('knee', 'both', 'pain'))).toBe('Knees · Pain');
    expect(flagLabelText(flagLabel('neck', 'centre', 'injury'))).toBe('Neck · Injury');
    expect(flagLabelText(flagLabel('tfl', 'L', 'limitation'))).toBe('L TFL · Limitation');
    // Labels once per flag on the view, even with a pin on each side.
    expect(flagMapLabels(flags, 'back')).toEqual(['1. Right shoulder · Pain', '2. Left knee · Pain', '3. Both glute medius · Limitation']);
    expect(flagMapLabels(flags, 'front')).toEqual(['1. Right shoulder · Pain', '2. Left knee · Pain']);
  });

  it('finds the flags on a region side', () => {
    const flags = [f('a', 'knee', 'L'), f('b', 'knee', 'both'), f('c', 'knee', 'R')];
    expect(flagNumbersOn(flags, 'knee', 'L')).toEqual([1, 2]);
    expect(flagNumbersOn(flags, 'knee', 'R')).toEqual([2, 3]);
  });
});

describe('hitTarget: what a tap lands on (figure units, 200 x 420)', () => {
  const knee = FIGURE_AREAS.knee;

  it('a joint wins inside its circle, on the side the viewer sees', () => {
    // Front view: the viewer's left half is the client's right.
    expect(hitTarget('front', knee, { areas: true })).toEqual({ id: 'knee', side: 'R', kind: 'area' });
    expect(hitTarget('front', { x: 200 - knee.x, y: knee.y }, { areas: true })).toEqual({ id: 'knee', side: 'L', kind: 'area' });
    // Back view: the viewer's left half is the client's left.
    expect(hitTarget('back', knee, { areas: true })).toEqual({ id: 'knee', side: 'L', kind: 'area' });
  });

  it('without joints, the knee (between thigh and shin) is no muscle, but snaps to one with a tolerance', () => {
    expect(hitTarget('front', knee, { areas: false })).toBeNull();
    expect(hitTarget('front', knee, { areas: false, tolerance: 10 })?.kind).toBe('muscle');
  });

  it('finds the muscle whose shape holds the point', () => {
    const quads = pathCentre(FIGURE_MUSCLES.front.quads!);
    expect(hitTarget('front', quads, { areas: true })).toEqual({ id: 'quads', side: 'R', kind: 'muscle' });
    expect(hitTarget('front', { x: 200 - quads.x, y: quads.y }, { areas: true })).toEqual({ id: 'quads', side: 'L', kind: 'muscle' });
    const lowBack = pathCentre(FIGURE_MUSCLES.back.lower_back!);
    expect(hitTarget('back', lowBack, { areas: true })).toEqual({ id: 'lower_back', side: 'L', kind: 'muscle' });
    expect(hitTarget('back', { x: 200 - lowBack.x, y: lowBack.y }, { areas: true })).toEqual({ id: 'lower_back', side: 'R', kind: 'muscle' });
  });

  it('abs is one region across the middle', () => {
    const abs = pathCentre(FIGURE_MUSCLES.front.abs!);
    expect(hitTarget('front', abs, { areas: true })).toEqual({ id: 'abs', side: 'none', kind: 'muscle' });
    expect(hitTarget('front', { x: 200 - abs.x, y: abs.y }, { areas: true })).toEqual({ id: 'abs', side: 'none', kind: 'muscle' });
  });

  it('only finds regions drawn on that view', () => {
    const glute = pathCentre(FIGURE_MUSCLES.back.glute_max!);
    expect(hitTarget('back', glute, { areas: false })?.id).toBe('glute_max');
    expect(hitTarget('front', glute, { areas: false })?.id).not.toBe('glute_max');
  });

  it('a near miss within the tolerance snaps to the closest region (44 pt targets on a small figure)', () => {
    // Just outside the figure, beside the right (viewer's left) forearm.
    const nearForearm = { x: 21, y: 190 };
    expect(hitTarget('front', nearForearm, { areas: true, tolerance: 0 })).toBeNull();
    expect(hitTarget('front', nearForearm, { areas: true, tolerance: 14 })).toEqual({ id: 'forearms', side: 'R', kind: 'muscle' });
  });

  it('a tap far from the body finds nothing', () => {
    expect(hitTarget('front', { x: 2, y: 2 }, { areas: true, tolerance: 20 })).toBeNull();
    expect(hitTarget('front', { x: 180, y: 300 }, { areas: true, tolerance: 10 })).toBeNull();
  });
});

describe('callout labels beside the figure', () => {
  const pin = (key: string, x: number, y: number, group = key) => ({ key, label: key, x, y, title: `${key}. T`, name: 'T', group });
  const opts = { labelHeight: 40, gap: 8, height: 420, ring: 15, lead: 40 };

  it('puts each label on its pin\u2019s side, level with it when there is room; untitled pins get none', () => {
    const { callouts, height } = calloutLayout([pin('1', 60, 100), pin('2', 140, 300), { key: 'x', label: '3', x: 50, y: 50 }], opts);
    expect(callouts.map((c) => [c.key, c.side, c.y])).toEqual([
      ['1', 'left', 100],
      ['2', 'right', 300],
    ]);
    // Straight out from the ring's edge to the label.
    expect(callouts[0]!.route).toEqual([{ x: 45, y: 100 }, { x: -40, y: 100 }]);
    expect(height).toBe(420);
  });

  it('labels a Both flag once, not on each side', () => {
    const both = calloutLayout([pin('k-0', 79, 293, 'k'), pin('k-1', 121, 293, 'k')], opts);
    expect(both.callouts).toHaveLength(1);
    expect(both.callouts[0]!.key).toBe('k');
  });

  it('puts every label on one side when asked (two figures side by side), a Both flag from its nearer pin', () => {
    const { callouts } = calloutLayout([pin('a', 140, 100), pin('k-0', 79, 293, 'k'), pin('k-1', 121, 293, 'k')], { ...opts, only: 'left' });
    expect(callouts.map((c) => [c.key, c.side])).toEqual([
      ['a', 'left'],
      ['k', 'left'],
    ]);
    expect(callouts[1]!.pin.key).toBe('k-0');
    expect(noCrossing(callouts.map((c) => c.route))).toBe(true);
  });

  it('routes every leader clear of other pins: both knees plus a shoulder, all labels on one side', () => {
    // Front view, labels all on the left (two figures side by side): both knees (one flag), a single right knee pain
    // at the same height would block, a shoulder above.
    const pins = [pin('s', 62, 82), pin('k-0', 79, 293, 'k'), pin('k-1', 121, 293, 'k'), pin('w', 160, 200)];
    const { callouts } = calloutLayout(pins, { ...opts, only: 'left' });
    expect(callouts.map((c) => c.key).sort()).toEqual(['k', 's', 'w']);
    // The Both flag leaves from its nearer pin, so it never crosses its own other pin.
    expect(callouts.find((c) => c.key === 'k')!.pin.key).toBe('k-0');
    expect(clearOfPins(callouts, pins, opts.ring)).toBe(true);
    expect(noCrossing(callouts.map((c) => c.route))).toBe(true);
  });

  it('elbows above or below a pin in the way, for a both-sides flag and two flags at one height', () => {
    // Labels on the left: L knee (viewer right) has R knee (another flag) level with it in the way.
    const pins = [pin('r', 79, 293), pin('l', 121, 293), pin('g-0', 80, 200, 'g'), pin('g-1', 120, 200, 'g')];
    const { callouts } = calloutLayout(pins, { ...opts, only: 'left' });
    const l = callouts.find((c) => c.key === 'l')!;
    // Up or down out of its ring first, then level past the other knee.
    expect(l.route[0]!.x).toBe(121);
    expect(Math.abs(l.route[1]!.y - 293)).toBeGreaterThanOrEqual(opts.ring + 2);
    expect(clearOfPins(callouts, pins, opts.ring)).toBe(true);
    expect(noCrossing(callouts.map((c) => c.route))).toBe(true);
    // With both sides free, same-height pins go to opposite sides, straight out.
    const free = calloutLayout(pins, opts);
    expect(free.callouts.find((c) => c.key === 'r')!.side).toBe('left');
    expect(free.callouts.find((c) => c.key === 'l')!.side).toBe('right');
    expect(free.callouts.find((c) => c.key === 'l')!.route).toHaveLength(2);
    expect(clearOfPins(free.callouts, pins, opts.ring)).toBe(true);
  });

  it('draws flags on the same spot as one pin ("2,3"), never pushing one off the knee', () => {
    const flags = [
      { id: 's', region: 'shoulders', side: 'R', type: 'pain' },
      { id: 'b', region: 'knee', side: 'both', type: 'pain' },
      { id: 'l', region: 'knee', side: 'L', type: 'injury' },
    ] as const;
    for (const view of ['front', 'back'] as const) {
      const { drawn, members } = mergeColocatedPins(flagPins(flags, view));
      const knee = drawn.find((p) => p.label === '2,3')!;
      expect(knee).toBeDefined();
      expect(knee.title).toBe('2. Both knees · Pain; 3. Left knee · Injury');
      expect(members.get(knee.key)!.map((m) => m.group)).toEqual(['b', 'l']);
      // Three pins on the map: the shoulder, the right knee (2) and the left knee (2,3).
      expect(drawn.map((p) => p.label).sort()).toEqual(['1', '2', '2,3']);
    }
  });

  it('keeps every nudged pin on its own body part (the real figure)', () => {
    const flags = [
      { id: 's', region: 'shoulders', side: 'R', type: 'pain' },
      { id: 'n', region: 'neck', side: 'centre', type: 'injury' },
      { id: 'b', region: 'knee', side: 'both', type: 'pain' },
      { id: 'l', region: 'knee', side: 'L', type: 'injury' },
      { id: 'g', region: 'glute_medius', side: 'both', type: 'limitation' },
      { id: 'w', region: 'wrist', side: 'L', type: 'pain' },
      { id: 'lb', region: 'lower_back', side: 'centre', type: 'limitation' },
    ] as const;
    for (const view of ['front', 'back'] as const) {
      const { drawn } = mergeColocatedPins(flagPins(flags, view));
      const spread = separatePins(drawn, 49, { view });
      spread.forEach((p, i) => {
        // On its body part, or (a middle pin on the drawing's seam, as the neck) never moved.
        const hit = hitTarget(view, p, { areas: true });
        if (hit?.id !== p.on!.region) expect(Math.hypot(p.x - drawn[i]!.x, p.y - drawn[i]!.y), `${view} ${p.label}`).toBeLessThan(0.1);
      });
    }
    // The neck and shoulder keep at least the room asked for.
    const pair = separatePins(mergeColocatedPins(flagPins(flags.slice(0, 2), 'front')).drawn, 49, { view: 'front' });
    expect(Math.hypot(pair[0]!.x - pair[1]!.x, pair[0]!.y - pair[1]!.y)).toBeGreaterThanOrEqual(48.9);
  });

  it('every leader ends at the pin that shows its number; a shared pin gets one label with a line per flag', () => {
    const flags = [
      { id: 's', region: 'shoulders', side: 'R', type: 'pain' },
      { id: 'b', region: 'knee', side: 'both', type: 'pain' },
      { id: 'l', region: 'knee', side: 'L', type: 'injury' },
      { id: 'n', region: 'neck', side: 'centre', type: 'injury' },
    ] as const;
    for (const view of ['front', 'back'] as const) {
      const { drawn, labels } = flagCalloutPins(flagPins(flags, view), view, 49);
      const shared = labels.find((l) => l.lines);
      expect(shared!.lines!.map((m) => m.label)).toEqual(['2', '3']);
      // Both knees and the left knee are labelled once, at "2,3"; the right knee's plain "2" has no label of its own.
      expect(labels.filter((l) => l.group === 'b' || l.group === 'l')).toEqual([]);
      for (const only of [undefined, 'left', 'right'] as const) {
        const { callouts } = calloutLayout(labels, { ...opts, ring: 21.8, obstacles: drawn, ...(only ? { only } : {}) });
        expect(callouts).toHaveLength(3);
        // Clear of every drawn pin, the unlabelled right knee "2" too.
        expect(clearOfPins(callouts.map((c) => ({ ...c, pin: drawn.find((d) => d.x === c.pin.x && d.y === c.pin.y)! })), drawn, 21.8), `${view} ${only}`).toBe(true);
        for (const c of callouts) {
          const numbers = (c.pin.lines ?? [c.pin]).map((m) => m.label);
          // The drawn pin carrying exactly those numbers...
          const pinOf = drawn.find((d) => d.label === numbers.join(','))!;
          expect(pinOf, `${view} ${numbers.join(',')}`).toBeDefined();
          // ...is where the leader starts: on its ring, out level or straight up or down.
          const [start] = c.route;
          expect(Math.hypot(start!.x - pinOf.x, start!.y - pinOf.y)).toBeCloseTo(21.8, 1);
        }
      }
    }
    // Skipped on this view (labelled on the other): a shared pin with all its flags skipped has no label.
    expect(flagCalloutPins(flagPins(flags, 'back'), 'back', 49, new Set(['b', 'l'])).labels.some((l) => l.lines)).toBe(false);
  });

  it('stacks a shared pin\'s taller label without overlapping its neighbours', () => {
    const two = { ...pin('m', 60, 100), lines: [pin('a', 60, 100), pin('b', 60, 100)] };
    const { callouts } = calloutLayout([pin('x', 60, 90), two, pin('y', 60, 110)], { ...opts, only: 'left' });
    const [x, m, y] = callouts;
    // Heights 40, 80, 40 with gaps of 8: centres at least 60 + 8 apart.
    expect(m!.y - x!.y).toBeGreaterThanOrEqual(68);
    expect(y!.y - m!.y).toBeGreaterThanOrEqual(68);
  });

  it('skips flags labelled on the other view', () => {
    expect(calloutLayout([pin('a', 60, 100), pin('b', 140, 100)], { ...opts, skip: new Set(['a']) }).callouts.map((c) => c.key)).toEqual(['b']);
  });

  it('stacks close labels in pin order with room between, and routes each in its own lane so lines never cross', () => {
    const { callouts } = calloutLayout([pin('b', 60, 105), pin('a', 60, 100), pin('c', 60, 160)], opts);
    expect(callouts.map((c) => c.key)).toEqual(['a', 'b', 'c']);
    expect(callouts.map((c) => c.y)).toEqual([100, 148, 196]);
    // a is level (straight); b and c turn in lanes: the higher one outer (nearer the labels).
    expect(callouts[0]!.route).toHaveLength(2);
    const laneB = callouts[1]!.route[1]!.x;
    const laneC = callouts[2]!.route[1]!.x;
    expect(laneB).toBeLessThan(laneC);
    expect(laneB).toBeGreaterThan(-40);
    expect(laneC).toBeLessThan(0);
    // Horizontal first: out level from the pin, then down, then across to the label.
    expect(callouts[1]!.route.map((p) => p.y)).toEqual([105, 105, 148, 148]);
    expect(noCrossing(callouts.map((c) => c.route))).toBe(true);
  });

  it('keeps labels inside the figure at the bottom, and grows only when too many', () => {
    const low = calloutLayout([pin('a', 60, 400), pin('b', 60, 410)], opts);
    expect(low.callouts.map((c) => c.y)).toEqual([352, 400]);
    expect(noCrossing(low.callouts.map((c) => c.route))).toBe(true);
    const many = calloutLayout(Array.from({ length: 10 }, (_, i) => pin(String(i), 60, 200)), { ...opts, only: 'left' });
    expect(many.callouts[0]!.y).toBe(20);
    expect(many.height).toBe(20 + 9 * 48 + 20);
  });

  it('sends a pin the other way when its way out would graze another pin (the neck past a shoulder)', () => {
    const { callouts } = calloutLayout([pin('shoulder', 62, 82), pin('neck', 96, 70)], opts);
    expect(callouts.find((c) => c.key === 'shoulder')!.side).toBe('left');
    expect(callouts.find((c) => c.key === 'neck')!.side).toBe('right');
  });

  it('nudges overlapping pins apart (neck and shoulder), mostly along the limb, and leaves distant ones alone', () => {
    const out = separatePins([pin('n', 96, 60), pin('s', 80, 72), pin('k', 79, 293)], 50);
    const [n, s, k] = out;
    expect(Math.hypot(n!.x - s!.x, n!.y - s!.y)).toBeGreaterThanOrEqual(49.9);
    // More up and down than sideways.
    expect(Math.abs(s!.y - 72)).toBeGreaterThan(Math.abs(s!.x - 80));
    expect(k).toMatchObject({ x: 79, y: 293 });
    // Level pins part sideways; the same point parts up and down.
    expect(separatePins([pin('a', 79, 293), pin('b', 121, 293)], 50).map((p) => p.x)).toEqual([75, 125]);
    expect(separatePins([pin('a', 50, 50), pin('b', 50, 50)], 20).map((p) => p.y)).toEqual([40, 60]);
    // Never further than maxShift from its place (a wrist pin stays on the arm).
    const crowded = separatePins([pin('a', 30, 200), pin('b', 30, 205), pin('c', 30, 210)], 50, { maxShift: 20 });
    expect(crowded.every((p, i) => Math.hypot(p.x - 30, p.y - [200, 205, 210][i]!) <= 20.01)).toBe(true);
  });
});

/** Whether any two orthogonal routes' segments cross (shared end points aside). */
function noCrossing(routes: { x: number; y: number }[][]): boolean {
  const segs = routes.map((r) => r.slice(1).map((p, i) => [r[i]!, p] as const));
  const cross = (a: readonly [{ x: number; y: number }, { x: number; y: number }], b: typeof a) => {
    const d = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return d(a[0], a[1], b[0]) * d(a[0], a[1], b[1]) < 0 && d(b[0], b[1], a[0]) * d(b[0], b[1], a[1]) < 0;
  };
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) for (const a of segs[i]!) for (const b of segs[j]!) if (cross(a, b)) return false;
  return true;
}

/** Whether every leader keeps clear of every other pin's ring (its own pin aside). */
function clearOfPins(callouts: { pin: { key: string }; route: { x: number; y: number }[] }[], pins: { key: string; x: number; y: number }[], ring: number): boolean {
  const dist = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = l === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l));
    return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
  };
  return callouts.every((c) =>
    pins.every((q) => q.key === c.pin.key || c.route.slice(1).every((b, i) => dist(q, c.route[i]!, b) >= ring)),
  );
}

describe('pinOrRegionAt (a tap on a drawn pin opens its own flag)', () => {
  // The phone's numbered ring at a 216 pt figure, in drawing units.
  const RING = (15 * 200) / 216;
  const all = (view: 'front' | 'back') =>
    BODY_REGIONS.filter((r) => regionOnView(r.id, view)).flatMap((r) => {
      const sides: ClientFlag['side'][] = r.sides === 'none' ? ['centre'] : r.midline ? ['L', 'R', 'centre'] : ['L', 'R'];
      return sides.map((side) => ({ id: `${r.id}-${side}`, region: r.id, side }));
    });

  it('returns every pin’s own region and side at its spot, alone or with every other pin drawn', () => {
    for (const view of ['front', 'back'] as const) {
      const flags = all(view);
      const everyPin = flagPins(flags, view);
      for (const f of flags) {
        for (const pin of flagPins([f], view)) {
          const own = { id: f.region, side: pin.on!.side, kind: bodyRegion(f.region)!.kind };
          expect(pinOrRegionAt(view, pin, [pin], RING, { areas: true }), `${view} ${f.id} alone`).toEqual(own);
          // With every pin drawn, the nearest wins: no two flags' pins sit on the same spot.
          const crowd = everyPin.filter((p) => p.x === pin.x && p.y === pin.y && p.on!.region !== f.region);
          if (crowd.length === 0) expect(pinOrRegionAt(view, pin, everyPin, RING, { areas: true }), `${view} ${f.id} crowd`).toEqual(own);
        }
      }
    }
  });

  // A point on the adductors' shape (the groin side of the inner thigh), off the pin.
  const INNER_THIGH = { x: 90.8, y: 219.5 };

  it('a tap off every pin is the body part under it; the old adductor spot still adds an adductor flag', () => {
    const [quadsR] = flagPins([{ id: 'q', region: 'quads', side: 'R' }], 'front');
    expect(pinOrRegionAt('front', INNER_THIGH, [quadsR!], RING, { areas: true })).toEqual({ id: 'adductors', side: 'R', kind: 'muscle' });
    expect(hitTarget('front', INNER_THIGH, { areas: true })).toEqual({ id: 'adductors', side: 'R', kind: 'muscle' });
    expect(pinOrRegionAt('front', INNER_THIGH, [], RING, { areas: true })).toEqual({ id: 'adductors', side: 'R', kind: 'muscle' });
    // The adductor pin sits over the quads' shape: a tap on it is the adductor flag, not a new quads one.
    const [addR] = flagPins([{ id: 'a', region: 'adductors', side: 'R' }], 'front');
    expect(hitTarget('front', addR!, { areas: true })?.id).toBe('quads');
    expect(pinOrRegionAt('front', { x: addR!.x + 5, y: addR!.y - 5 }, [addR!], RING, { areas: true })).toEqual({ id: 'adductors', side: 'R', kind: 'muscle' });
  });
});

describe('separatePins with anchored pins (PIN_ANCHOR)', () => {
  it('moves an anchored pin that sits off its own shape, on its own half', () => {
    const pins = flagPins([{ id: 'a', region: 'adductors', side: 'R' }, { id: 'q', region: 'quads', side: 'R' }], 'front');
    const [add, quads] = separatePins(pins, 20, { view: 'front' });
    expect(add!.x !== pins[0]!.x || add!.y !== pins[0]!.y).toBe(true);
    expect(add!.x).toBeLessThan(100);
    expect(Math.hypot(add!.x - quads!.x, add!.y - quads!.y)).toBeGreaterThan(19.9);
  });

  it('keeps a Both adductor pair on their own halves', () => {
    const [l, r] = separatePins(flagPins([{ id: 'b', region: 'adductors', side: 'both' }], 'front'), 49, { view: 'front' });
    expect(Math.min(l!.x, r!.x)).toBeLessThan(100);
    expect(Math.max(l!.x, r!.x)).toBeGreaterThan(100);
  });
});
