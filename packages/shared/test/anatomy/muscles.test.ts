import { describe, expect, it } from 'vitest';
import {
  BODY_AREAS,
  BODY_REGIONS,
  FIGURE_AREAS,
  FIGURE_MUSCLES,
  MUSCLE_GROUPS,
  MUSCLE_IDS,
  bodyRegion,
  isBodyRegionId,
  isMuscleId,
  muscleGroup,
  pinPoints,
  regionBothName,
  regionOnView,
  regionSideLabel,
  regionSideName,
  regionSides,
} from '../../src/index';

describe('muscle catalogue', () => {
  it('lists every muscle id once, in the catalogue order', () => {
    expect(MUSCLE_GROUPS.map((m) => m.id)).toEqual([...MUSCLE_IDS]);
    expect(new Set(BODY_REGIONS.map((r) => r.id)).size).toBe(BODY_REGIONS.length);
  });

  it('keeps ids stable: lower snake case, and the board regions are all there', () => {
    for (const r of BODY_REGIONS) expect(r.id).toMatch(/^[a-z][a-z_]{1,39}$/);
    // The approved boards name these; steps 2 and 3 tag exercises and findings to them.
    for (const id of ['neck', 'hip_flexors', 'tfl', 'glute_medius', 'glute_max', 'adductors', 'calves', 'lats', 'upper_traps', 'mid_lower_traps']) {
      expect(isMuscleId(id)).toBe(true);
    }
    expect(bodyRegion('tfl')?.name).toBe('TFL');
    expect(bodyRegion('hip_flexors')?.name).toBe('Hip flexors');
  });

  it('draws every muscle on at least one view, and only on the views it lists', () => {
    for (const m of MUSCLE_GROUPS) {
      expect(m.views.length).toBeGreaterThan(0);
      for (const view of ['front', 'back'] as const) {
        expect(FIGURE_MUSCLES[view][m.id as keyof (typeof FIGURE_MUSCLES)['front']] !== undefined).toBe(m.views.includes(view));
        expect(regionOnView(m.id, view)).toBe(m.views.includes(view));
      }
    }
  });

  it('gives each body area a tap point, on both views, and keeps areas out of muscle lookups', () => {
    for (const a of BODY_AREAS) {
      expect(FIGURE_AREAS[a.id as keyof typeof FIGURE_AREAS]).toBeDefined();
      expect(regionOnView(a.id, 'front') && regionOnView(a.id, 'back')).toBe(true);
      expect(isMuscleId(a.id)).toBe(false);
      expect(muscleGroup(a.id)).toBeUndefined();
      expect(isBodyRegionId(a.id)).toBe(true);
    }
    expect(isBodyRegionId('spleen')).toBe(false);
    expect(isBodyRegionId(null)).toBe(false);
  });

  it('supports sides: L and R for most, one region for abs', () => {
    expect(regionSides('glute_medius')).toEqual(['L', 'R']);
    expect(regionSides('abs')).toEqual(['none']);
    expect(bodyRegion('neck')?.midline).toBe(true);
    expect(bodyRegion('lower_back')?.midline).toBe(true);
    expect(bodyRegion('knee')?.midline).toBe(false);
  });

  it('names a region on a side', () => {
    expect(regionSideLabel('glute_medius', 'L')).toBe('Glute medius · L');
    expect(regionSideLabel('abs', 'none')).toBe('Abs');
    expect(regionSideName('knee', 'L')).toBe('Left knee');
    expect(regionSideName('tfl', 'R')).toBe('Right TFL');
    expect(regionSideName('hip_flexors', 'R')).toBe('Right hip flexor');
    expect(regionSideName('calves', 'L')).toBe('Left calf');
    expect(regionBothName('calves')).toBe('Both calves');
    expect(regionBothName('knee')).toBe('Both knees');
    expect(regionBothName('foot')).toBe('Both feet');
    expect(regionBothName('glute_medius')).toBe('Both glute medius');
  });
});

describe('pinPoints', () => {
  it('puts the left knee on the viewer’s right on the front and the viewer’s left on the back (as the board)', () => {
    const knee = FIGURE_AREAS.knee;
    expect(pinPoints('knee', 'L', 'front')).toEqual([{ x: 200 - knee.x, y: knee.y }]);
    expect(pinPoints('knee', 'L', 'back')).toEqual([{ x: knee.x, y: knee.y }]);
    expect(pinPoints('knee', 'both', 'front')).toHaveLength(2);
  });

  it('centres a midline flag, and splits a centre flag on a sided region into both sides', () => {
    const [neck] = pinPoints('neck', 'centre', 'front');
    expect(neck!.x).toBe(100);
    expect(neck!.y).toBeGreaterThan(58);
    expect(neck!.y).toBeLessThan(80);
    expect(pinPoints('quads', 'centre', 'front')).toHaveLength(2);
  });

  // The phone's numbered ring is 15 pt; at the narrowest Injuries figure (206 pt wide) that is about 14.6 units.
  const PHONE_RING = (15 * 200) / 206;

  it('puts an adductor pin on the inner thigh, clear of the groin and the midline (owner, Dec 2026)', () => {
    const [right] = pinPoints('adductors', 'R', 'front');
    const [left] = pinPoints('adductors', 'L', 'front');
    // Front view: the client's right is the viewer's left.
    expect(right!.x + PHONE_RING).toBeLessThan(100);
    expect(left!.x - PHONE_RING).toBeGreaterThan(100);
    expect(left).toEqual({ x: 200 - right!.x, y: right!.y });
    // The crotch is at y = 209 (272 in MoveKit's box, scaled): the whole ring sits below it.
    for (const p of [right!, left!]) expect(p.y - PHONE_RING).toBeGreaterThan(210);
    expect(pinPoints('adductors', 'both', 'front')).toEqual([left, right]);
  });

  it('keeps the TFL pin off the hip’s tap area', () => {
    const [tfl] = pinPoints('tfl', 'R', 'front');
    const [hip] = pinPoints('hip', 'R', 'front');
    expect(Math.hypot(tfl!.x - hip!.x, tfl!.y - hip!.y)).toBeGreaterThan(10);
  });

  it('puts the back neck pin on the neck, below the head, on its own side', () => {
    const [left] = pinPoints('neck', 'L', 'back');
    const [centre] = pinPoints('neck', 'centre', 'back');
    // The back head ends at y = 55 (FIGURE_BODY.back.head); the neck pin sits just below it.
    expect(left!.y).toBeGreaterThan(54);
    expect(left!.y).toBeLessThan(62);
    expect(left!.x).toBeLessThan(100);
    expect(centre).toEqual({ x: 100, y: left!.y });
  });

  it('keeps the mid/lower traps pin between the shoulder blades, clear of the rotator cuff', () => {
    const [traps] = pinPoints('mid_lower_traps', 'L', 'back');
    const [cuff] = pinPoints('rotator_cuff', 'L', 'back');
    expect(Math.hypot(traps!.x - cuff!.x, traps!.y - cuff!.y)).toBeGreaterThan(PHONE_RING);
    expect(traps!.x).toBeGreaterThan(88);
    expect(traps!.x).toBeLessThan(100);
    // A Both pair does not overlap across the spine.
    const [r] = pinPoints('mid_lower_traps', 'R', 'back');
    expect(r!.x - traps!.x).toBeGreaterThanOrEqual(18);
  });

  it('keeps the back upper traps pin clear of the back neck pin', () => {
    const [traps] = pinPoints('upper_traps', 'L', 'back');
    const [neck] = pinPoints('neck', 'L', 'back');
    expect(Math.hypot(traps!.x - neck!.x, traps!.y - neck!.y)).toBeGreaterThan(PHONE_RING);
  });

  it('has no pin on a view without the region', () => {
    expect(pinPoints('glute_medius', 'L', 'front')).toEqual([]);
    expect(pinPoints('chest', 'R', 'back')).toEqual([]);
  });
});
