import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(new URL('../app/(app)/log/[id]/summary.tsx', import.meta.url), 'utf8');

describe('Workout Summary screen (painter P6)', () => {
  it('has no row of small earned-sticker circles under Save image', () => {
    expect(src).not.toContain('summary-stickers');
    expect(src).not.toContain('summaryStickers');
  });
  it('shows "Swapped for <planned name>" only from the swap record', () => {
    expect(src).toContain('summary-swapped-for');
    expect(src).toContain('log?.swap?.replacesWorkoutId');
  });
  it('takes its numbers from the shared comparison, not new maths', () => {
    expect(src).toContain('buildSummaryView');
    expect(src).not.toContain('progressRecap');
  });
});
