import { describe, expect, it } from 'vitest';
import { dropsSuffix, partWidth, summaryFit, summarySizes } from './round-summary-fit';

// The folded line's room for its parts: the sets column (iPhone SE 343 pt, iPhone 17 370 pt) less the card's 2 pt and
// the line's 12 pt padding each side, the 26 pt round dot, "Round 2" (≈ 66 pt at 18 pt), the 18 pt chevron, three 10 pt gaps.
const room = (column: number) => column - 2 * 2 - 2 * 12 - 26 - 66 - 18 - 3 * 10;
const SE = room(343);
const PHONE = room(370);

describe('summaryFit: a folded round, one line, the biggest size that fits', () => {
  it('full size is the mock-up: 20 pt dot, 12 pt numeral, 15 pt value, 5 / 11 pt gaps', () => {
    expect(summarySizes(1)).toEqual({ dot: 20, numeral: 12, value: 15, dotGap: 5, partGap: 11 });
  });

  it('two exercises are always full size, on an iPhone SE too', () => {
    expect(summaryFit(['45 × 10', '70 × 12'], SE)).toEqual({ sizes: summarySizes(1), shown: 2, suffix: false, ellipsis: false });
    expect(summaryFit(['132.5 × 10', '70 × 12'], SE)).toMatchObject({ sizes: summarySizes(1), shown: 2, ellipsis: false });
    // The measured mock-up: "45 × 10" at 15 pt is about 41 pt; the estimate never comes in under it.
    expect(partWidth('45 × 10', summarySizes(1)) - 25).toBeGreaterThanOrEqual(41);
    // Even when they don't fit: full size, then "…".
    const tight = summaryFit(['132.5 × 10 100 × 8', '132.5 × 10'], SE);
    expect(tight.sizes.dot).toBe(20);
    expect(tight.ellipsis).toBe(true);
  });

  it('three exercises at typical values fit an iPhone 17, stepping down only as needed', () => {
    const fit = summaryFit(['45 × 10', '70 × 12', '25 × 12'], PHONE);
    expect(fit).toMatchObject({ shown: 3, ellipsis: false });
    expect(fit.sizes.dot).toBeGreaterThanOrEqual(17);
  });

  it('three exercises at typical values fit an iPhone SE whole, stepping down no further than 75%', () => {
    const fit = summaryFit(['45 × 10', '70 × 12', '25 × 12'], SE);
    expect(fit).toMatchObject({ shown: 3, ellipsis: false });
    expect(fit.sizes.dot).toBeGreaterThanOrEqual(15);
  });

  it('two exercises fit at full size on an iPhone 17 and an SE', () => {
    expect(summaryFit(['45 × 10', '70 × 12'], PHONE)).toMatchObject({ sizes: summarySizes(1), shown: 2, ellipsis: false });
    expect(summaryFit(['45 × 10', '70 × 12'], SE)).toMatchObject({ sizes: summarySizes(1), shown: 2, ellipsis: false });
  });

  it('still too wide at 75%: the first parts whole, then "…", never wrapping', () => {
    const texts = ['132.5 × 10', '132.5 × 10', '132.5 × 10'];
    const fit = summaryFit(texts, SE);
    expect(fit.ellipsis).toBe(true);
    expect(fit.sizes).toEqual(summarySizes(0.75));
    expect(fit.shown).toBeLessThan(3);
    const used = fit.shown * partWidth('132.5 × 10', fit.sizes) + (fit.shown - 1) * fit.sizes.partGap;
    expect(used).toBeLessThanOrEqual(SE);
  });

  it('the drops are one count at the end, an item of the fit', () => {
    expect(dropsSuffix(0)).toBeNull();
    expect(dropsSuffix(1)).toBe('· +1 drop');
    expect(dropsSuffix(2)).toBe('· +2 drops');
    // Two exercises and their drops are three items: a small step down keeps the count on the line.
    const two = summaryFit(['45 × 10', '70 × 12'], PHONE, 1, '· +2 drops');
    expect(two).toMatchObject({ shown: 2, suffix: true, ellipsis: false });
    expect(two.sizes.dot).toBeGreaterThanOrEqual(16);
    // On an iPhone SE, two exercises and their drop count step down slightly and all show.
    expect(summaryFit(['45 × 10', '70 × 12'], SE, 1, '· +1 drop')).toMatchObject({ shown: 2, suffix: true, ellipsis: false });
    expect(summaryFit(['45 × 10', '70 × 12'], SE, 1, '· +2 drops')).toMatchObject({ shown: 2, suffix: true, ellipsis: false });
  });

  it('the drop count never goes: when the line overflows, values are cut before it', () => {
    const fit = summaryFit(['132.5 × 10', '132.5 × 10', '132.5 × 10'], SE, 1, '· +3 drops');
    expect(fit).toMatchObject({ suffix: true, ellipsis: true });
    expect(fit.shown).toBeLessThan(3);
    // Two exercises with big values on an SE: the count still shows.
    expect(summaryFit(['132.5 × 10', '132.5 × 10'], SE, 1, '· +2 drops')).toMatchObject({ suffix: true });
    // It takes room: a line that fits whole without it may need to step down with it.
    const without = summaryFit(['45 × 10', '70 × 12', '25 × 12'], PHONE);
    const withDrops = summaryFit(['45 × 10', '70 × 12', '25 × 12'], PHONE, 1, '· +2 drops');
    expect(withDrops.sizes.value).toBeLessThanOrEqual(without.sizes.value);
  });

  it('Dynamic Type grows the line, capped at 130%', () => {
    expect(summarySizes(1, 2)).toMatchObject({ dot: 26, value: 19.5 });
  });

  it('before the line is measured, every part shows at full size', () => {
    expect(summaryFit(['45 × 10', '70 × 12', '25 × 12', '30 × 15'], 0)).toMatchObject({ shown: 4, ellipsis: false });
  });
});
