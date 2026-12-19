import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, groupSpace, shadow, typeLadder } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { ACCOUNT_ROW_MIN, ACCOUNT_SKELETON, accountGroupTitle, accountListCard, accountTickColor } = await import('./painter-account');
const { sectionLabelSpacing } = await import('./painter-style');

describe.each(['light', 'dark'] as const)('account lists in %s', (t) => {
  it('list card is the L1 card without padding or gap', () => {
    expect(accountListCard(t)).toMatchObject({ backgroundColor: colors[t].card, borderColor: cardLevels[t].edge, borderWidth: 1, borderRadius: 20, padding: 0, gap: 0, overflow: 'hidden', boxShadow: shadow.md[t] });
  });
  it('group title is the text2 section label with its spacing', () => {
    expect(accountGroupTitle(t)).toMatchObject({ color: colors[t].text2, textTransform: 'uppercase', marginTop: sectionLabelSpacing.marginTop, marginHorizontal: sectionLabelSpacing.marginHorizontal });
  });
  it('group title is one ladder step bigger than the section label, with more room below', () => {
    expect(accountGroupTitle(t)).toMatchObject({ fontSize: typeLadder.secondary.size, lineHeight: typeLadder.secondary.lineHeight, marginBottom: sectionLabelSpacing.marginBottom + groupSpace.insideRows });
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

const { contrastRatio } = await import('@caltracker/design-tokens');
const { deleteButtonStyle, deleteCalloutStyle, deleteDialogStyle, deleteFieldStyle, deletedTickStyle } = await import('./painter-account');

describe.each(['light', 'dark'] as const)('delete account in %s (P16)', (t) => {
  const c = colors[t];
  it('on button: filled error with the onError label, >= 4.5 : 1', () => {
    const on = deleteButtonStyle(true, t);
    expect(on.box.backgroundColor).toBe(c.error);
    expect(on.label.color).toBe(c.onError);
    expect(on.spinner).toBe(c.onError);
    expect(contrastRatio(String(on.label.color), String(on.box.backgroundColor))).toBeGreaterThanOrEqual(4.5);
  });
  it('off button: error label on the error tint, >= 4.5 : 1, with an error hairline', () => {
    const off = deleteButtonStyle(false, t);
    expect(off.box).toMatchObject({ backgroundColor: c.errorBg, borderColor: c.error, minHeight: 52 });
    expect(contrastRatio(String(off.label.color), String(off.box.backgroundColor))).toBeGreaterThanOrEqual(4.5);
  });
  it('callout and field text read on the nest fill', () => {
    const co = deleteCalloutStyle(t);
    expect(contrastRatio(String(co.text.color), String(co.box.backgroundColor))).toBeGreaterThanOrEqual(4.5);
    const f = deleteFieldStyle(false, t);
    expect(contrastRatio(String(f.color), String(f.backgroundColor))).toBeGreaterThanOrEqual(4.5);
    expect(deleteFieldStyle(true, t).borderColor).toBe(c.primary);
  });
  it('dialog: title, message, No and Yes all >= 4.5 : 1 on the card; buttons >= 48 high', () => {
    const d = deleteDialogStyle(t);
    for (const s of [d.title, d.message, d.noText, d.yesText]) expect(contrastRatio(String(s.color), c.card)).toBeGreaterThanOrEqual(4.5);
    expect(d.yesText.color).toBe(c.error);
    expect(d.no.minHeight).toBeGreaterThanOrEqual(48);
    expect(d.yes.minHeight).toBeGreaterThanOrEqual(48);
  });
  it('deleted tick: onPrimary on primary, >= 3 : 1 (icon)', () => {
    const k = deletedTickStyle(t);
    expect(contrastRatio(k.mark, String(k.circle.backgroundColor))).toBeGreaterThanOrEqual(3);
  });
});

describe('Dark delete label fix', () => {
  it('is Obsidian, not white: white on the Dark error red was 2.9 : 1', () => {
    expect(deleteButtonStyle(true, 'dark').label.color).toBe(colors.dark.bg);
    expect(contrastRatio(colors.light.onError, colors.dark.error)).toBeLessThan(4.5); // light onError is white
    expect(contrastRatio(colors.dark.onError, colors.dark.error)).toBeGreaterThanOrEqual(6);
  });
});
