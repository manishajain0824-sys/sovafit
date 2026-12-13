import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COVERAGE_GROUP_IDS } from '@caltracker/shared';
import { CoverageFigure, figureShapes, GROUP_OF_MUSCLE } from './coverage-figure';
import { BACK_MUSCLE_PATHS, FRONT_MUSCLE_PATHS } from './movekit-paths';

describe('CoverageFigure art', () => {
  it('draws every one of the 14 coverage groups on the front or the back', () => {
    const front = figureShapes('front').groups;
    const back = figureShapes('back').groups;
    for (const id of COVERAGE_GROUP_IDS) expect((front.get(id)?.length ?? 0) + (back.get(id)?.length ?? 0), id).toBeGreaterThan(0);
  });

  it('maps every MoveKit muscle to a group (Tibialis joins Calves), so nothing is left neutral', () => {
    const names = new Set([...Object.keys(FRONT_MUSCLE_PATHS), ...Object.keys(BACK_MUSCLE_PATHS)]);
    const neutral = [...names].filter((n) => !(n in GROUP_OF_MUSCLE));
    expect(neutral).toEqual([]);
    expect(GROUP_OF_MUSCLE.Tibialis).toBe('calves');
    expect(figureShapes('front').neutral).toEqual([]);
  });

  it('names each group with its state, has no per-muscle ticks, and flags the selection', () => {
    const html = renderToStaticMarkup(<CoverageFigure view="front" label="Front of body" states={{ chest: 'covered', quads: 'missing' }} selected="chest" onPick={() => {}} />);
    expect(html).toContain('aria-label="Front of body"');
    expect(html).toContain('aria-label="Chest, covered"');
    expect(html).toContain('aria-label="Quads, missing"');
    expect(html).not.toMatch(/ l2\.2,2\.4/);
    expect(html).toContain('aria-pressed="true"');
    expect(html.match(/role="button"/g)?.length).toBe(figureShapes('front').groups.size);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});
