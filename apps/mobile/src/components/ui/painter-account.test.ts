import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, shadow } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { ACCOUNT_ROW_MIN, ACCOUNT_SKELETON, accountGroupTitle, accountListCard, accountTickColor } = await import('./painter-account');
const { sectionLabelSpacing } = await import('./painter-style');

describe.each(['light', 'dark'] as const)('account lists in %s', (t) => {
  it('list card is the L1 card without padding or gap', () => {
    expect(accountListCard(t)).toMatchObject({ backgroundColor: colors[t].card, borderColor: cardLevels[t].edge, borderWidth: 1, borderRadius: 20, padding: 0, gap: 0, overflow: 'hidden', boxShadow: shadow.md[t] });
  });
  it('group title is the text2 section label with its spacing', () => {
    expect(accountGroupTitle(t)).toMatchObject({ color: colors[t].text2, fontSize: 12, textTransform: 'uppercase', ...sectionLabelSpacing });
  });
  it('tick is primary', () => {
    expect(accountTickColor(t)).toBe(colors[t].primary);
  });
});

describe('account constants', () => {
  it('rows are 56 high; skeleton has three rows', () => {
    expect(ACCOUNT_ROW_MIN).toBe(56);
    expect(ACCOUNT_SKELETON.rows).toBe(3);
  });
});
