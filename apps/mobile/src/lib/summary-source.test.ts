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
  it('Share always opens its choices, "Save as image" first, without waiting for the sticker', () => {
    expect(src).toMatch(/const share = \(\) => setShareMenu\(true\);/);
    expect(src).toMatch(/items=\{\[\s*\{\s*title: 'Save as image',\s*testID: 'summary-save-as-image',\s*onPress: \(\) => void picture\.save\(\)/);
    expect(src).toContain("title: 'Share this workout'");
    expect(src).toContain("title: 'Share your PRs'");
    // The sticker card keeps its own "Save image".
    expect(src).toContain('<SaveImageButton');
  });
  it('the saved picture is drawn only once asked for, at its own height, and the sticker picture as before', () => {
    expect(src).toContain("useSaveOnDemand('own')");
    expect(src).toContain('{view && picture.mounted ? (');
    expect(src).toContain('useSaveCard(card)');
  });
  it('takes its numbers from the shared comparison, not new maths', () => {
    expect(src).toContain('buildSummaryView');
    expect(src).not.toContain('progressRecap');
  });
});
