// Largest-text faults on the Food screens (30 Dec): words stay whole, numbers stay readable. The app has no component
// renderer in unit tests, so the wiring is checked from each screen's source; the card and recipe page have their own.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(__dirname, '../../app/(app)', p), 'utf8');

describe('Recipes list at the largest text', () => {
  const src = read('recipes/index.tsx');

  it('the tabs keep "From coach" and "Favorites" on one line each, shrinking to fit', () => {
    expect(src).toContain('<Segmented options={tabsFor(sharing)} value={tab} onChange={setTab} label="Recipes" testIDPrefix="recipes-tab" kit fit />');
  });

  it('the one-word title shrinks instead of breaking', () => {
    expect(src).toContain('const large = useLargeText();');
    expect(src).toMatch(/testID="recipes-title" \{\.\.\.titleFit\('Recipes', large\)\}>/);
  });
});

describe('Edit meal at the largest text', () => {
  it('"+ Photo" fits inside its square', () => {
    expect(read('food/meal.tsx')).toMatch(/\{\.\.\.numberFit\(large\)\} \{\.\.\.\(large \? \{ maxFontSizeMultiplier: TITLE_MAX_SCALE \} : \{\}\)\}>\+ Photo</);
  });
});

describe("The coach's meal page at the largest text", () => {
  const src = read('coach-meals/[id].tsx');

  it('the macro tiles go 2 by 2 and each number and unit shows whole', () => {
    expect(src).toContain('const large = isLargeText(fontScale);');
    expect(src).toContain('large && styles.tilesLarge');
    expect(src).toContain('large && styles.tileLarge');
    expect(src).toContain("tilesLarge: { flexWrap: 'wrap' }");
    expect(src).toContain("tileLarge: { flexBasis: '45%', flexGrow: 1 }");
    expect(src).toContain('<Text style={styles.tileNumber} {...numberFit(large)}>{t.value}</Text>');
    expect(src).toContain("<Text style={text('caption')} {...numberFit(large)}>{t.unit}</Text>");
  });
});

describe('Another member’s recipe at the largest text', () => {
  const src = read('recipes/shared/[id].tsx');

  it('the line about your own copy scrolls with the page, so the pinned part leaves room to read', () => {
    expect(src).toContain('const large = useLargeText();');
    expect(src).toContain('{footer.note && !large ? note : null}');
    expect(src).toContain('{canSave && large && footer.note ? note : null}');
  });
});

describe('The share sheet with the keyboard up', () => {
  const src = readFileSync(join(__dirname, 'recipe-share-sheet.tsx'), 'utf8');

  it('scrolls to the words box when the keyboard shrinks the sheet, so what you type is in view', () => {
    expect(src).toContain('const scroll = useRef<ScrollViewInstance>(null);');
    expect(src).toContain('<ScrollView ref={scroll}');
    // Scrolled once the keyboard has finished moving: a scroll during the layout itself does nothing on the phone.
    expect(src).toContain('const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), KEYBOARD_SETTLE_MS);');
    expect(src).toContain('return () => clearTimeout(t);');
    expect(src).toContain('}, [keyboard]);');
  });
});
