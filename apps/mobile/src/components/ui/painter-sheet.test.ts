import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, shadow } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const m = await import('./painter-sheet');

describe.each(['light', 'dark'] as const)('painter sheet in %s', (t) => {
  it('surface is the page colour with a 26 radius and an edge hairline', () => {
    expect(m.sheetSurface(t)).toMatchObject({ backgroundColor: colors[t].bg, borderColor: cardLevels[t].edge, borderTopWidth: 1, borderTopLeftRadius: 26, borderTopRightRadius: 26 });
  });
  it('grab bar uses the line token', () => {
    expect(m.grabBar(t)).toMatchObject({ backgroundColor: colors[t].line, width: 36, height: 4 });
  });
  it('group is the L1 card with sh-sm', () => {
    expect(m.sheetGroup(t, 22)).toMatchObject({ backgroundColor: colors[t].card, borderColor: cardLevels[t].edge, borderWidth: 1, borderRadius: 22, boxShadow: shadow.sm[t] });
  });
  it('labels are text, or error when destructive, at least 12 px', () => {
    expect(m.sheetLabel(t, false).color).toBe(colors[t].text);
    expect(m.sheetLabel(t, true).color).toBe(colors[t].error);
    expect(m.sheetIconColor(t, true)).toBe(colors[t].error);
    expect(m.sheetIconColor(t, false)).toBe(colors[t].text);
    expect(Number(m.sheetLabel(t, false).fontSize)).toBeGreaterThanOrEqual(12);
    expect(Number(m.sheetNote(t).fontSize)).toBeGreaterThanOrEqual(12);
    expect(m.sheetHeading(t).color).toBe(colors[t].text);
    expect(m.sheetDivider(t)).toBe(colors[t].divider);
  });
});

it('rows are at least 52 high (tap target over 44)', () => {
  expect(m.SHEET_ROW_MIN).toBe(52);
});
