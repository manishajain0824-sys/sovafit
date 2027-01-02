import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SEARCH_STEPS, SEARCH_STEPS_LABEL, stepIconSize } from './food-search-flow';

// Food search steps (MJ 24 Dec, drawing ~/sovafit-ops/feedback/2026-12-24-search-steps): the words, and how both screens use them.
const read = (p: string) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');
const add = read('app/(app)/food/add.tsx');
const search = read('app/(app)/food/search.tsx');
const hook = read('lib/use-food-search.ts');
const flow = read('lib/food-search-flow.ts');
const steps = read('components/food/search-steps.tsx');
const group = read('components/food/food-ui.tsx');

describe('the steps as drawn', () => {
  it('Your foods, Sovafit foods, then USDA: two done, USDA still running', () => {
    expect(SEARCH_STEPS).toEqual([
      { label: 'Your foods', done: true },
      { label: 'Sovafit foods', done: true },
      { label: 'Checking USDA foods', done: false },
    ]);
    expect(SEARCH_STEPS_LABEL).toBe('Your foods, done. Sovafit foods, done. Checking USDA foods.');
  });
  it('the tick and ring grow with the text, at most to twice their size', () => {
    expect([0.8, 1, 1.5, 2, 3.1].map(stepIconSize)).toEqual([18, 18, 27, 36, 36]);
  });
  it('is one element for a screen reader, the ring stands still with Reduce Motion, colours come from the tokens', () => {
    expect(steps).toContain('accessibilityLabel={SEARCH_STEPS_LABEL}');
    expect(steps).toContain('accessibilityRole="progressbar"');
    expect(steps).toMatch(/if \(reduce\) return;/);
    expect(steps).toContain('searchStepsStyle(scheme)');
  });
});

describe('both screens', () => {
  it('Add to a meal: the steps take the place of "Searching foods…", inside the list card with no line above', () => {
    expect(add).toMatch(/foodState === 'searching' && foodSearch\.steps\(ownRead\) \? \(\s*<SearchSteps noLineAbove testID="meal-food-steps" \/>\s*\) : foodSearch\.searching && foodState === 'searching' \? \(/);
    expect(add).toContain("{foodSearch.slow ? 'Still searching…' : 'Searching foods…'}");
  });
  it('Add to a meal: "Your foods" is ticked only when favorites, recent and my foods were all read', () => {
    expect(add).toContain('setOwnRead(fav !== null && rec !== null && mine !== null);');
  });
  it('Add food: the steps sit inside the card under the foods; "Searching more…" shows only without them', () => {
    // Still inside the card, right under the foods; only the failed-search row (never shown with the steps) may follow them.
    expect(search).toMatch(/\)\}\s*\{state === 'searching' && stepsShown \? <SearchSteps noLineAbove testID="food-search-steps" \/> : null\}\s*\{state === 'error' && merged\.length > 0 \? failureRow\(true\) : null\}\s*<\/FoodGroup>/);
    expect(search).toContain("state === 'searching' && stepsShown ? null : state === 'searching' ? (");
    // "Your foods" is ticked only when those lists really loaded: not after a failed read.
    expect(search).toContain('const stepsShown = steps(loaded && listError === null);');
    expect(search).toContain("{slow ? 'Still searching…' : 'Searching more…'}");
  });
  it('Add food: local rows first, USDA rows below (no ranking across the two)', () => {
    expect(search).not.toContain('localThenUsda');
    // A food already listed above (Favorites, Recent or My foods matches) is not listed again below.
    expect(search).toContain('mergeSearchResults(term, refHits ?? [], hits ?? [], [...matchFavs, ...matchRecent, ...matchMine].map((r) => r.food))');
  });
  it('a new word never keeps the last word\'s USDA rows under it', () => {
    expect(hook).toMatch(/onLocal: \(foods, answered\) => \{[^}]*setRefHits\(foods\);[^}]*setHits\(\(prev\) => keptHits\(term, prev\)\);/);
  });
  it('USDA failing with foods on screen: one short line with Retry, on both', () => {
    // The words come from searchFailureLine (tested in food-search-flow.test.ts): both screens ask it, counting every row on screen.
    expect(flow).toContain("return p.rowsShown ? 'USDA foods didn’t answer.' : (p.usdaError ?? \"Couldn't search foods.\");");
    expect(add).toContain('{foodSearch.failureLine(foodRows.length > 0)}');
    expect(search).toContain('{failureLine(merged.length + matchFavs.length + matchRecent.length + matchMine.length > 0)}');
    expect(add + search).not.toContain('USDA foods didn’t answer.');
    expect(add + search).not.toContain("Couldn't load more foods.");
    expect(add).toContain('testID="meal-food-retry"');
    expect(search).toContain('testID="food-search-retry"');
  });
  it('Add food: the USDA line with Retry sits inside the card when the card has foods, as drawn for Add to a meal', () => {
    // Inside the card: a child of FoodGroup (it draws the line above), after the steps.
    expect(search).toMatch(/<SearchSteps noLineAbove testID="food-search-steps" \/> : null\}\s*\{state === 'error' && merged\.length > 0 \? failureRow\(true\) : null\}\s*<\/FoodGroup>/);
    // No food in the card (only the lists above matched, or nothing): the line stays under it, as before.
    expect(search).toContain("{state === 'error' ? (merged.length > 0 ? null : failureRow(false)) : state === 'searching' && stepsShown ? null : state === 'searching' ? (");
    // One row, one Retry, one test id: never both places at once.
    expect(search.split('testID="food-search-error"').length).toBe(2);
    expect(search.split('testID="food-search-retry"').length).toBe(2);
  });
  it('Add food: the list scrolls above the keyboard, so the steps and the USDA foods can be reached while typing', () => {
    const list = search.split('\n').find((l) => l.includes('<ScrollView onScrollBeginDrag={swipeRows.closeOpen}')) ?? '';
    expect(list).toContain('automaticallyAdjustKeyboardInsets');
    expect(list).toContain('keyboardShouldPersistTaps="handled"');
    // Add to a meal already does.
    expect(add.split('\n').find((l) => l.includes('<ScrollView onScrollBeginDrag={swipeRows.closeOpen}')) ?? '').toContain('automaticallyAdjustKeyboardInsets');
  });
  it('nothing found anywhere keeps today’s words', () => {
    expect(add).toContain('No matches. Try Search all foods below, or Create.');
    expect(search).toContain('No foods match. Try another word, or create the food.');
  });
});

describe('the hook', () => {
  it('starts the one-second wait with the search and forgets it with the next one', () => {
    expect(hook).toContain('stepsTimer = setTimeout(() => alive && setWaited(true), SEARCH_STEPS_AFTER_MS);');
    expect(hook).toContain('clearTimeout(stepsTimer);');
    expect(hook).toMatch(/setSlow\(false\);\s*setWaited\(false\);/);
  });
  it('ticks "Sovafit foods" only for THIS search, and shows no steps once USDA failed', () => {
    expect(hook).toMatch(/onLocal: \(foods, answered\) => \{[^}]*setRefHits\(foods\);[^}]*setLocalPending\(false\);/);
    expect(hook).toContain('searchStepsShown({ waited, ownReady, localDone: !localPending, localFailed, usdaPending: usdaPending && searchError === null })');
  });
  it('a Sovafit search that did not answer: no tick, never "no matches", and Retry on both screens', () => {
    expect(hook).toMatch(/onLocal: \(foods, answered\) => \{\s*setLocalFailed\(!answered\);/);
    // A new search starts clean.
    expect(hook).toMatch(/setWaited\(false\);\s*setLocalFailed\(false\);/);
    expect(hook).toContain('usdaCount, localFailed })');
    expect(hook).toContain('searchFailureLine({ localFailed, rowsShown, usdaError: searchError })');
    // Add a meal: the line with Retry shows even with no row on screen, in place of "No matches".
    expect(add).toContain("foodState !== 'searching' && !(foodState === 'error' && foodSearch.localFailed) ? (");
    expect(add).toContain("{foodState === 'error' && (foodRows.length > 0 || foodSearch.localFailed) ? (");
  });
});

describe('the list card', () => {
  it('draws no separator above a child marked noLineAbove', () => {
    expect(group).toContain('i > 0 && !(isValidElement<{ noLineAbove?: boolean }>(r) && r.props.noLineAbove)');
  });
});
