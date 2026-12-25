// What the label screens read on top of the tested rules (reading.ts) and the person's column choice. None of it may
// change a number the frozen rules give.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLabel, readLabel, type LabelPass } from '../../../src/nutrition/label';

const DIR = join(__dirname, 'fixtures');
const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const passesOf = (f: string) => (JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { passes: LabelPass[] }).passes;

// One line per row, words 10 wide per letter (as in fixtures.test.ts).
const pass = (rows: string[]): LabelPass => ({
  lines: rows.map((t, i) => {
    const y = i * 30;
    let x = 0;
    const w = t.split(' ').map((word) => {
      const x0 = x;
      x += word.length * 10 + 10;
      return { t: word, q: [[x0, y], [x - 10, y], [x - 10, y + 20], [x0, y + 20]] };
    });
    return { t, c: 1, q: [[0, y], [x - 10, y], [x - 10, y + 20], [0, y + 20]], w };
  }),
} as unknown as LabelPass);
const REST = ['Protein 10 g', 'Carbohydrate 40 g', 'Fat 5.5 g'];

describe('readLabel', () => {
  it.each(files)('%s: the rules’ result is passed through untouched', (f) => {
    const p = passesOf(f);
    const { kj, unit, named, low, columns, ...rules } = readLabel(p);
    expect(rules).toEqual(parseLabel(p));
    expect([kj === null || kj > 0, unit === 'g' || unit === 'ml', Array.isArray(named), Array.isArray(low)]).toEqual([true, true, true, true]);
    expect(columns).toBe(f === 'TR104.json' ? 2 : 0);
  });

  it('says which kJ number the calories were worked out from', () => {
    const r = readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 1590 kJ', ...REST])]);
    expect([r.vals.kcal, r.kj]).toEqual([380, 1590]);
  });

  it('says nothing about kJ when the calories were printed', () => {
    expect(readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 250 kcal', ...REST])]).kj).toBeNull();
    expect(readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 1590 kJ / 380 kcal', ...REST])]).kj).toBeNull();
    expect(readLabel([]).kj).toBeNull();
  });

  it('a drink label (100 ml) is in millilitres, a food label in grams', () => {
    expect(readLabel([pass(['Nutrition Information', 'Per 100 ml', 'Energy 42 kcal', ...REST])]).unit).toBe('ml');
    expect(readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 250 kcal', ...REST])]).unit).toBe('g');
    expect(readLabel(passesOf('TR104.json')).unit).toBe('ml');
    expect(readLabel([]).unit).toBe('g');
  });

  it('lists the names printed, read or not, and the ones printed as "less than"', () => {
    const r = readLabel(passesOf('IN14.json'));
    expect(r.named).toEqual(['added', 'carbs', 'fat', 'kcal', 'protein', 'sodium']);
    expect(r.low).toEqual(['sugar']);
    expect(r.vals.protein).toBeUndefined(); // printed, not read: the screens say so
    expect(readLabel([])).toMatchObject({ named: [], low: [] });
  });
});

describe('the person’s column choice ("Which column is for 100 g?")', () => {
  it('TR104 is a label where the rules had to guess', () => {
    expect(parseLabel(passesOf('TR104.json')).flags).toEqual(['column guessed']);
  });

  it('left = the column the rules guessed: same numbers, no longer all marked Check', () => {
    const guess = parseLabel(passesOf('TR104.json'));
    const left = parseLabel(passesOf('TR104.json'), { column: 0 });
    expect(left.vals).toEqual(guess.vals);
    expect([left.basis, left.flags, left.check]).toEqual([100, ['column picked'], []]);
  });

  it('right = the other column’s numbers', () => {
    const right = parseLabel(passesOf('TR104.json'), { column: 1 });
    expect(right.flags).toEqual(['column picked']);
    expect(right.vals).not.toEqual(parseLabel(passesOf('TR104.json')).vals);
    expect(right.vals.sodium).toBe(4);
  });

  it.each(files.filter((f) => f !== 'TR104.json'))('%s: a choice changes nothing where the rules did not guess', (f) => {
    const p = passesOf(f);
    for (const column of [0, 1] as const) expect(parseLabel(p, { column })).toEqual(parseLabel(p));
  });
});

// A table: each row is [name, ...cells]; cell i sits at xs[i - 1] (the title stays left of the number columns).
const grid = (title: string[], rows: string[][], xs: number[]): LabelPass => {
  const out: unknown[] = [];
  let y = 0;
  const line = (t: string, x0: number) => {
    let x = x0;
    const w = t.split(' ').map((word) => {
      const a = x;
      x += word.length * 10 + 10;
      return { t: word, q: [[a, y], [x - 10, y], [x - 10, y + 20], [a, y + 20]] };
    });
    out.push({ t, c: 1, q: [[x0, y], [x - 10, y], [x - 10, y + 20], [x0, y + 20]], w });
  };
  for (const t of title) {
    line(t, 0);
    y += 30;
  }
  for (const r of rows) {
    r.forEach((cell, i) => line(cell, i === 0 ? 0 : xs[i - 1]!));
    y += 30;
  }
  return { lines: out } as unknown as LabelPass;
};

describe('review fixes (24 Dec): the serving’s own unit, kcal printed without its unit, three columns', () => {
  it('a label with only a serving in millilitres is in millilitres ("240 ml" never becomes "240 g")', () => {
    const drink = readLabel([pass(['Nutrition Facts', 'Serving size 240 ml', 'Calories 110', ...REST])]);
    expect([drink.basis, drink.unit]).toEqual([240, 'ml']);
    expect(readLabel([pass(['Nutrition Facts', 'Serving size 240 mL', 'Calories 110', ...REST])]).unit).toBe('ml');
    const food = readLabel([pass(['Nutrition Facts', 'Serving size 30 g', 'Calories 110', ...REST])]);
    expect([food.basis, food.unit]).toEqual([30, 'g']);
  });

  it('numbers for 100 g stay in grams when the serving beside them is in millilitres, and the other way round', () => {
    expect(readLabel([pass(['Nutrition Information', 'Per 100 g', 'Serving size 240 ml', 'Energy 250 kcal', ...REST])]).unit).toBe('g');
    expect(readLabel([pass(['Nutrition Information', 'Per 100 ml', 'Serving size 30 g', 'Energy 42 kcal', ...REST])]).unit).toBe('ml');
  });

  it('says nothing about kJ when the calories were printed without "kcal"', () => {
    const sameLine = readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 1590 kJ / 380', ...REST])]);
    expect([sameLine.vals.kcal, sameLine.kj]).toEqual([380, null]);
    const ownLine = readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 1590 kJ', '380', ...REST])]);
    expect([ownLine.vals.kcal, ownLine.kj]).toEqual([380, null]);
    // Another name's number that happens to match is not the calories.
    const other = readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 1590 kJ', 'Protein 10 g', 'Carbohydrate 40 g', 'Fat 5.5 g', 'Sodium 380 mg'])]);
    expect([other.vals.kcal, other.kj]).toEqual([380, 1590]);
  });

  const ROWS = [
    ['Energy', '250 kcal', '75 kcal', '150 kcal'],
    ['Protein', '10 g', '3 g', '6 g'],
    ['Carbohydrate', '40 g', '12 g', '24 g'],
    ['Fat', '5.5 g', '1.6 g', '3.2 g'],
    ['Sugars', '12 g', '3.6 g', '7.2 g'],
  ];
  const TITLE = ['Nutrition information', 'Values per 100 g and per portion'];

  it('says how many number columns there are where the rules had to guess', () => {
    const three = [grid(TITLE, ROWS, [600, 720, 840])];
    const two = [grid(TITLE, ROWS.map((r) => r.slice(0, 3)), [600, 720])];
    expect([readLabel(three).flags, readLabel(three).columns]).toEqual([['column guessed'], 3]);
    expect([readLabel(two).flags, readLabel(two).columns]).toEqual([['column guessed'], 2]);
    // Left and right are the outer two; the count stays after a pick.
    expect([readLabel(three, { column: 0 }).vals.kcal, readLabel(three, { column: 1 }).vals.kcal, readLabel(three, { column: 1 }).columns]).toEqual([250, 150, 3]);
    expect(readLabel([pass(['Nutrition Information', 'Per 100 g', 'Energy 250 kcal', ...REST])]).columns).toBe(0);
    expect(readLabel([]).columns).toBe(0);
  });
});
