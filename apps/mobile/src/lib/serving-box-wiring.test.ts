// Add food's screen can't be rendered here: these hold the lines that keep a "+" from adding twice or going unseen.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '../app/(app)/food/add.tsx'), 'utf8');
const between = (a: string, b: string) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));

describe('the serving box on Add food (add.tsx)', () => {
  it('"Choose foods one by one" does nothing while an add is running, as closing does', () => {
    expect(between('onOneByOne={() => {', 'openPastMeal(card)')).toMatch(/^onOneByOne=\{\(\) => \{\s+if \(logging\.current\) return;/);
    expect(src).toContain('onClose={() => !logging.current && closeBox()}');
  });
  it('a meal row adds with Undo, and by its numbers with no signal', () => {
    const add = between('async function addMealBox', 'function openFoodSearch');
    expect(add).toContain('undoMessage: logged(at.kcal)');
    expect(add).toContain("r === 'no-signal' && numbers");
    expect(between('function undoLast', 'function askPhoto')).toContain('undoFoods(undo.foods)');
  });
  it('a food waits for the saved packets before it opens at an amount', () => {
    expect(between('function addRecentFood', 'function openRecentFood')).toContain('Promise.all([fetchFoodVersion(f.versionId, f.usual), packetsRead.current])');
  });
});
