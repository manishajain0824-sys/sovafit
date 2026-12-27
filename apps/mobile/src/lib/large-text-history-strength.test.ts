import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Seen on the iPhone SE simulator at the largest text (26 Dec 2026). The pictures are the real check; these keep the
// two places on the shared helpers.
const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

describe('largest text: the preview, its History, the Strength page and Today’s Community row', () => {
  it('puts each exercise’s line under its name, so "Assisted" is not broken inside the word', () => {
    const sheet = read('components/plan/history-sheet.tsx');
    expect(sheet).toContain('style={[{ gap: space[3] }, stackWhenLarge(large)]}');
    expect(sheet).toContain('style={[{ flex: 1 }, stackedFill(large)]}');
  });

  it('keeps "1 mo" and "3 mo" on one line inside their pills, from large text up only (below it nothing changes)', () => {
    const page = read('app/(app)/progress-detail/strength.tsx');
    const picker = page.slice(page.indexOf('<Segmented'), page.indexOf('/>', page.indexOf('<Segmented')));
    expect(picker).toContain('testIDPrefix="strength-range"');
    expect(picker).toContain('fit={large}');
  });

  it('stops the preview’s workout name growing where the other screen titles stop', () => {
    const title = read('app/(app)/plan/[id].tsx').split('\n').find((l) => l.includes("text('screenTitle'), styles.title, styles.shrink"));
    expect(title).toContain('maxFontSizeMultiplier={TITLE_MAX_SCALE}');
  });

  it('gives the Community row’s words a whole line under the icon, so "Community" is not broken', () => {
    const cards = read('components/today/today-cards.tsx');
    const peek = cards.slice(cards.indexOf('export function CommunityPeek'), cards.indexOf('const styles'));
    expect(peek).toContain('large && styles.peekWordsLarge');
    expect(peek).toContain("{...buttonLabelFit('Community', large)}");
    expect(peek).toContain('numberOfLines={large ? undefined : 1}');
    expect(peek.match(/wrapWhenLarge\(large\)/g)).toHaveLength(2);
    expect(cards).toMatch(/peekWordsLarge: \{ flexGrow: 1, flexShrink: 0, flexBasis: '100%' \}/);
  });
});
