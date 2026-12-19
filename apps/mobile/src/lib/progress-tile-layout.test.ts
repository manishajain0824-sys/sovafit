import { describe, expect, it } from 'vitest';
import { PROGRESS_GRID_STYLE, PROGRESS_TILE_CARD_STYLE, PROGRESS_TILE_STYLE, progressTileCardStyle } from './progress-tile-layout';

/** Tiny flex model: two tiles per row, each content height given; returns the rendered card height per tile. */
function rowHeights(contents: number[], perRow = 2): number[] {
  expect(PROGRESS_GRID_STYLE.alignItems).toBe('stretch');
  expect(PROGRESS_TILE_CARD_STYLE.flex).toBe(1);
  const out: number[] = [];
  for (let i = 0; i < contents.length; i += perRow) {
    const row = contents.slice(i, i + perRow).map((c) => Math.max(c, PROGRESS_TILE_CARD_STYLE.minHeight));
    const h = Math.max(...row);
    row.forEach(() => out.push(h));
  }
  return out;
}

describe('progress tile layout', () => {
  it("centres only the Metrics tile's content vertically (still left-aligned); every other tile is unchanged", () => {
    expect(progressTileCardStyle('metrics')).toMatchObject({ ...PROGRESS_TILE_CARD_STYLE, justifyContent: 'center' });
    expect(progressTileCardStyle('metrics')).not.toHaveProperty('alignItems');
    for (const key of ['strength', 'bests', 'consistency', 'zoo', 'food']) expect(progressTileCardStyle(key)).toBe(PROGRESS_TILE_CARD_STYLE);
    expect(PROGRESS_TILE_CARD_STYLE).not.toHaveProperty('justifyContent');
  });
  it('lays tiles out two per row, wrapping, stretched', () => {
    expect(PROGRESS_GRID_STYLE).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(PROGRESS_TILE_STYLE).toMatchObject({ flexBasis: '47%', flexGrow: 1, flexDirection: 'column' });
  });
  it('a long tile (two-line name + two-line caption) and a short tile get the same height', () => {
    const [strength, metrics] = rowHeights([170, 90]);
    expect(strength).toBe(metrics);
    expect(strength).toBe(170);
  });
  it('the six-tile grid has equal heights within every row', () => {
    const h = rowHeights([170, 90, 100, 95, 80, 85]);
    expect(h[0]).toBe(h[1]);
    expect(h[2]).toBe(h[3]);
    expect(h[4]).toBe(h[5]);
    expect(h).toHaveLength(6);
  });
});
