import { describe, expect, it } from 'vitest';
import { compactTimes, partWidth, summaryFit, summarySizes, SUMMARY_FULL } from './round-summary-fit';

// The folded line's room for its parts: the sets column (iPhone SE 343 pt, 6.1" iPhone 370 pt) less the card's 2 pt and
// the line's 12 pt padding each side, the 26 pt round dot, "Round 2" (≈ 66 pt at 18 pt), the 18 pt chevron, three 10 pt gaps.
const room = (column: number) => column - 2 * 2 - 2 * 12 - 26 - 66 - 18 - 3 * 10;
const SE = room(343);
const PHONE = room(370);
const CAPTION = 13;

describe('summaryFit: a folded round, one line, the biggest size that fits', () => {
  it('full size is a 20 pt dot with a 12 pt numeral', () => {
    expect(summarySizes(1, CAPTION)).toEqual({ dot: 20, numeral: 12, dotGap: 5, partGap: 11, value: 13 });
    expect(SUMMARY_FULL.dot).toBe(20);
  });

  it('two exercises are always full size', () => {
    expect(summaryFit(['45×10', '70×12'], SE, CAPTION)).toEqual({ sizes: summarySizes(1, CAPTION), shown: 2, ellipsis: false });
    // Even when they don't fit: full size, then "…".
    const tight = summaryFit(['132.5×10 +↓ 100×8', '132.5×10'], SE, CAPTION);
    expect(tight.sizes.dot).toBe(20);
    expect(tight.ellipsis).toBe(true);
  });

  it('three exercises at typical values fit a 6.1" phone at full size or a small step down', () => {
    const fit = summaryFit(['45×10', '70×12', '25×12'], PHONE, CAPTION);
    expect(fit).toMatchObject({ shown: 3, ellipsis: false });
    expect(fit.sizes.dot).toBeGreaterThanOrEqual(18);
  });

  it('three exercises on an iPhone SE step down (to 80% at most) before anything is cut', () => {
    const fit = summaryFit(['45×10', '70×12', '25×12'], SE, CAPTION);
    expect(fit).toMatchObject({ shown: 3, ellipsis: false });
    expect(fit.sizes.dot).toBeLessThan(20);
    expect(fit.sizes.dot).toBeGreaterThanOrEqual(16);
  });

  it('still too wide at 80% (132.5×10 three times on an SE): the first parts whole, then "…", never wrapping', () => {
    const texts = ['132.5×10', '132.5×10', '132.5×10'];
    const fit = summaryFit(texts, SE, CAPTION);
    expect(fit.ellipsis).toBe(true);
    expect(fit.sizes).toEqual(summarySizes(0.8, CAPTION));
    expect(fit.shown).toBeGreaterThanOrEqual(1);
    expect(fit.shown).toBeLessThan(3);
    const used = fit.shown * partWidth('132.5×10', fit.sizes) + (fit.shown - 1) * fit.sizes.partGap;
    expect(used).toBeLessThanOrEqual(SE);
  });

  it('Dynamic Type grows the line, capped at 130%', () => {
    expect(summarySizes(1, CAPTION, 2).dot).toBe(26);
    expect(summarySizes(1, CAPTION, 2).value).toBe(17);
  });

  it('before the line is measured, every part shows at full size', () => {
    expect(summaryFit(['45×10', '70×12', '25×12', '30×15'], 0, CAPTION)).toMatchObject({ shown: 4, ellipsis: false });
  });

  it('the folded line writes 45×10', () => {
    expect(compactTimes('45 × 10 +↓ 30 × 8')).toBe('45×10 +↓ 30×8');
  });
});
