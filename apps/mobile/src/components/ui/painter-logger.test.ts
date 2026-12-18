import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, contrastRatio, shadow } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { bottomSheetStyle, formBarColors, formEditLink, formHeaderTitle, formNoteBox, formNumberBadge, formRoundBack, formSavedText, heroCtaStyle, painterSpinnerColor, revealStage, sheetOptionStyle, statusChipStyle, toolPillStyle } = await import('./painter-logger');

const AA = 4.5;
const NON_TEXT = 3;

describe.each(['light', 'dark'] as const)('logger, reveal and form styles in %s', (t) => {
  const c = colors[t];

  it('spinner is primary and visible on the page', () => {
    expect(painterSpinnerColor(t)).toBe(c.primary);
    expect(contrastRatio(c.primary, c.bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('hero CTA is the primary fill with sh-md, 50 high, readable label', () => {
    const s = heroCtaStyle(t);
    expect(s.box).toMatchObject({ minHeight: 50, backgroundColor: c.primary, boxShadow: shadow.md[t] });
    expect(contrastRatio(s.label.color as string, c.primary)).toBeGreaterThanOrEqual(AA);
  });

  it('reveal stage follows the theme and every word on it passes AA', () => {
    const r = revealStage(t);
    expect(r.screen.backgroundColor).toBe(c.bg);
    for (const style of [r.lead, r.words, r.quiet]) expect(contrastRatio(style.color as string, c.bg)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(r.onPrimary.color as string, r.primary.backgroundColor as string)).toBeGreaterThanOrEqual(AA);
    // Ghost: text on the card fill, and the primary edge visible against the page.
    expect(contrastRatio(r.words.color as string, r.ghost.backgroundColor as string)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(r.ghost.borderColor as string, c.bg)).toBeGreaterThanOrEqual(NON_TEXT);
    expect(r.ghost.borderWidth).toBe(1.5);
  });

  it('form bar: primary fill visible on its track and the page', () => {
    const b = formBarColors(t);
    expect(b.track.backgroundColor).toBe(c.track);
    expect(b.fill.backgroundColor).toBe(c.primary);
    expect(contrastRatio(c.primary, c.track)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('form header title and saved mark read on the page', () => {
    expect(formHeaderTitle(t)).toMatchObject({ fontFamily: 'serif-700', fontSize: 20, color: c.text });
    expect(contrastRatio(formSavedText(t).color as string, c.bg)).toBeGreaterThanOrEqual(AA);
  });

  it('section number badge and done tick pass contrast', () => {
    const open = formNumberBadge(false, t);
    expect(open.box).toMatchObject({ backgroundColor: cardLevels[t].nest, borderColor: c.primary, borderWidth: 1.5 });
    expect(contrastRatio(open.text.color as string, cardLevels[t].nest)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.primary, c.card)).toBeGreaterThanOrEqual(NON_TEXT);
    const done = formNumberBadge(true, t);
    expect(done.box.backgroundColor).toBe(c.primary);
    expect(contrastRatio(done.tick, c.primary)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('note box is the nested fill with readable label and text', () => {
    const n = formNoteBox(t);
    expect(n.box).toMatchObject({ backgroundColor: cardLevels[t].nest, borderWidth: 1, borderColor: cardLevels[t].nestBd });
    expect(contrastRatio(n.who.color as string, cardLevels[t].nest)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.text, cardLevels[t].nest)).toBeGreaterThanOrEqual(AA);
  });

  it('Edit link is primary and passes AA on the row card', () => {
    const l = formEditLink(t);
    expect(l.color).toBe(c.primary);
    expect(contrastRatio(l.color as string, c.card)).toBeGreaterThanOrEqual(AA);
  });

  it('round back is the card-fill icon button', () => {
    expect(formRoundBack(t)).toMatchObject({ backgroundColor: c.card, borderWidth: 1, borderColor: cardLevels[t].edge, boxShadow: shadow.sm[t] });
  });

  it('sheet options: off is nest with readable text, on is primary with onPrimary, outline keeps the nest', () => {
    const off = sheetOptionStyle(false, t);
    expect(off.box).toMatchObject({ backgroundColor: cardLevels[t].nest, borderColor: cardLevels[t].nestBd, boxShadow: shadow.sm[t] });
    expect(contrastRatio(off.text.color as string, cardLevels[t].nest)).toBeGreaterThanOrEqual(AA);
    const on = sheetOptionStyle(true, t);
    expect(on.box.backgroundColor).toBe(c.primary);
    expect(contrastRatio(on.text.color as string, c.primary)).toBeGreaterThanOrEqual(AA);
    const ring = sheetOptionStyle(true, t, true);
    expect(ring.box).toMatchObject({ backgroundColor: cardLevels[t].nest, borderWidth: 1.5, borderColor: c.primary });
    expect(contrastRatio(c.primary, cardLevels[t].nest)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('bottom sheet is the card fill with the edge hairline', () => {
    expect(bottomSheetStyle(t)).toMatchObject({ backgroundColor: c.card, borderTopWidth: 1, borderColor: cardLevels[t].edge });
  });

  it('status chip label passes AA on its fill', () => {
    const s = statusChipStyle(t);
    expect(s.box).toMatchObject({ backgroundColor: c.fill, borderColor: c.divider });
    expect(contrastRatio(s.text.color as string, c.fill)).toBeGreaterThanOrEqual(AA);
  });

  it('tool pills: card + edge idle, tint + primary ring running; the text token passes AA on both', () => {
    expect(toolPillStyle(false, t)).toMatchObject({ backgroundColor: c.card, borderWidth: 1, borderColor: cardLevels[t].edge, boxShadow: shadow.sm[t] });
    const run = toolPillStyle(true, t);
    expect(run).toMatchObject({ backgroundColor: c.selectedTint, borderWidth: 1.5, borderColor: c.primary });
    expect(contrastRatio(c.text, c.selectedTint)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.primary, c.selectedTint)).toBeGreaterThanOrEqual(NON_TEXT);
  });
});
