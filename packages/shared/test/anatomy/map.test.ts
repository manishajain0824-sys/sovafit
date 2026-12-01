import { describe, expect, it } from 'vitest';
import { FIGURE_AREAS, flagMapLabels, flagNumbersOn, flagPins, hitTarget, mapTargets, pathCentre, FIGURE_MUSCLES, regionKey, type ClientFlag } from '../../src/index';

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
    expect(front[1]).toMatchObject({ x: 121, y: 293 });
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
    expect(flagPins([f('x', 'knee', 'L')], 'front')[0]!.title).toBeUndefined();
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
    const nearForearm = { x: 30, y: 190 };
    expect(hitTarget('front', nearForearm, { areas: true, tolerance: 0 })).toBeNull();
    expect(hitTarget('front', nearForearm, { areas: true, tolerance: 14 })).toEqual({ id: 'forearms', side: 'R', kind: 'muscle' });
  });

  it('a tap far from the body finds nothing', () => {
    expect(hitTarget('front', { x: 2, y: 2 }, { areas: true, tolerance: 20 })).toBeNull();
    expect(hitTarget('front', { x: 180, y: 300 }, { areas: true, tolerance: 10 })).toBeNull();
  });
});
