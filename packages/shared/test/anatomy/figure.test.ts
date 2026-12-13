import { describe, expect, it } from 'vitest';
import { BACK_MUSCLE_PATHS, BODY_REGIONS, BODY_SILHOUETTES, FIGURE_AREAS, FIGURE_BODY, FIGURE_HEIGHT, FIGURE_MUSCLES, FIGURE_NEUTRAL, FIGURE_WIDTH, FRONT_MUSCLE_PATHS, hitTarget, mapTargets, pinPoints, regionOnView, type BodySide, type BodyView } from '../../src/index';

// The body map is MoveKit's figure (movekit-paths.ts), scaled into the 200 x 420 box. Same regions as before: every one
// keeps a tap target and a pin on the views it is drawn on.

const VIEWS: readonly BodyView[] = ['front', 'back'];
const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('the body map figure (MoveKit art)', () => {
  it('has a target and a pin for every region on each view it is drawn on, and none on the other', () => {
    for (const r of BODY_REGIONS) {
      for (const view of VIEWS) {
        const drawn = r.views.includes(view);
        expect(regionOnView(r.id, view), `${r.id} ${view}`).toBe(drawn);
        const targets = mapTargets(view, true).filter((t) => t.id === r.id);
        expect(targets.length, `${r.id} ${view} targets`).toBe(drawn ? (r.sides === 'none' ? 1 : 2) : 0);
        for (const side of ['L', 'R'] as BodySide[]) {
          const pins = pinPoints(r.id, side, view);
          expect(pins.length, `${r.id} ${side} ${view} pin`).toBe(drawn ? 1 : 0);
          for (const p of pins) {
            expect(p.x).toBeGreaterThan(0);
            expect(p.x).toBeLessThan(FIGURE_WIDTH);
            expect(p.y).toBeGreaterThan(0);
            expect(p.y).toBeLessThan(FIGURE_HEIGHT);
          }
        }
      }
    }
  });

  it('draws only absolute path commands M L C Q Z (the scaling relies on every number pair being a point)', () => {
    const all = [
      ...Object.values(FRONT_MUSCLE_PATHS).flat(),
      ...Object.values(BACK_MUSCLE_PATHS).flat(),
      ...VIEWS.flatMap((v) => [BODY_SILHOUETTES[v].body, BODY_SILHOUETTES[v].head, ...BODY_SILHOUETTES[v].ears, ...BODY_SILHOUETTES[v].accents]),
    ];
    for (const d of all) expect(d.replace(/[MLCQZ0-9.,\s-]/g, ''), d.slice(0, 30)).toBe('');
  });

  it('keeps every region shape on the viewer’s left half and inside the box, and the body inside the box', () => {
    for (const view of VIEWS) {
      for (const [id, d] of Object.entries(FIGURE_MUSCLES[view])) {
        const n = nums(d);
        const xs = n.filter((_, i) => i % 2 === 0);
        const ys = n.filter((_, i) => i % 2 === 1);
        expect(Math.max(...xs), `${id} ${view} x`).toBeLessThanOrEqual(100.5);
        expect(Math.min(...xs), `${id} ${view} x`).toBeGreaterThan(0);
        expect(Math.max(...ys), `${id} ${view} y`).toBeLessThan(FIGURE_HEIGHT);
      }
      for (const d of FIGURE_NEUTRAL[view]) expect(Math.max(...nums(d).filter((_, i) => i % 2 === 0))).toBeLessThanOrEqual(100.5);
      const b = nums(FIGURE_BODY[view].body);
      expect(Math.min(...b.filter((_, i) => i % 2 === 0))).toBeGreaterThan(0);
      expect(Math.max(...b.filter((_, i) => i % 2 === 0))).toBeLessThan(FIGURE_WIDTH);
      // Room under the feet for the L / R letters (drawn at y = 412, 15 px tall).
      expect(Math.max(...b.filter((_, i) => i % 2 === 1))).toBeLessThan(FIGURE_HEIGHT - 20);
    }
  });

  it('puts every joint tap area on the body, on both sides and views, without two joints overlapping', () => {
    const areas = Object.entries(FIGURE_AREAS);
    for (const view of VIEWS) {
      for (const [id, a] of areas) {
        for (const x of [a.x, FIGURE_WIDTH - a.x]) {
          const hit = hitTarget(view, { x, y: a.y }, { areas: true });
          expect(hit, `${id} ${view}`).toMatchObject({ id, kind: 'area' });
        }
        const b = nums(FIGURE_BODY[view].body);
        expect(a.x - a.r, id).toBeGreaterThan(Math.min(...b.filter((_, i) => i % 2 === 0)));
      }
    }
    for (const [i, [ida, a]] of areas.entries()) {
      for (const [idb, b] of areas.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${ida} / ${idb}`).toBeGreaterThanOrEqual(a.r + b.r);
    }
  });

  it('keeps the joints in order down the arm (elbow, wrist) and the leg (hip, knee, ankle, foot)', () => {
    const { elbow, wrist, hip, knee, ankle, foot } = FIGURE_AREAS;
    expect(elbow.y).toBeLessThan(wrist.y);
    expect(elbow.y).toBeLessThan(hip.y);
    expect(hip.y).toBeLessThan(knee.y);
    expect(knee.y).toBeLessThan(ankle.y);
    expect(ankle.y).toBeLessThan(foot.y);
  });

  it('lets a tap at the edge of every muscle shape snap to a region (44 pt targets)', () => {
    for (const view of VIEWS) {
      for (const [id, d] of Object.entries(FIGURE_MUSCLES[view])) {
        const n = nums(d).slice(0, 2);
        expect(hitTarget(view, { x: n[0]!, y: n[1]! }, { areas: false, tolerance: 6 }), `${id} ${view}`).not.toBeNull();
      }
    }
  });
});
