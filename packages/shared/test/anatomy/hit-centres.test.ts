import { describe, expect, it } from 'vitest';
import { FIGURE_AREAS, FIGURE_MUSCLES, FIGURE_WIDTH, hitTarget, pathBoxCentre, type BodyAreaId, type BodyView, type MuscleId } from '../../src/index';

describe('every pickable region has a tap target at its bounding-box centre (what a click on the radio hits)', () => {
  for (const view of ['front', 'back'] as BodyView[]) {
    for (const [id, d] of Object.entries(FIGURE_MUSCLES[view]) as [MuscleId, string][]) {
      for (const half of ['viewer-left', 'viewer-right'] as const) {
        it(`${view} ${id} (${half})`, () => {
          const c = pathBoxCentre(d);
          const x = half === 'viewer-left' ? c.x : FIGURE_WIDTH - c.x;
          const hit = hitTarget(view, { x, y: c.y }, { areas: true });
          expect(hit?.id).toBe(id);
        });
      }
    }
    for (const id of Object.keys(FIGURE_AREAS) as BodyAreaId[]) {
      it(`${view} ${id} (area, both halves)`, () => {
        const a = FIGURE_AREAS[id];
        for (const x of [a.x, FIGURE_WIDTH - a.x]) expect(hitTarget(view, { x, y: a.y }, { areas: true })?.id).toBe(id);
      });
    }
  }
});
