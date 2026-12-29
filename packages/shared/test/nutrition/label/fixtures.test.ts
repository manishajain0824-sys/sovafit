// Real label readings (Open Food Facts photos, CC BY-SA; credit in each file): text and positions only, never the
// photos. `expected` is the frozen Python rules' output (parse2.py) on exactly these readings.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLabel, type LabelPass } from '../../../src/nutrition/label';
import { PyRe } from '../../../src/nutrition/label/py';
import { differences, type PyResult } from './compare';

const DIR = join(__dirname, 'fixtures');
const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();

describe('parseLabel on real label readings', () => {
  it('has labels from India, Brazil and Turkey', () => {
    for (const c of ['IN', 'BR', 'TR']) expect(files.filter((f) => f.startsWith(c)).length).toBeGreaterThanOrEqual(4);
  });

  it.each(files)('%s gives the same result as the Python rules', (f) => {
    const fx = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { credit: string; expected: PyResult; passes: LabelPass[] };
    expect(fx.credit).toMatch(/CC BY-SA/);
    expect(differences(fx.expected, parseLabel(fx.passes))).toEqual([]);
  });

  // One line per row, words 10 wide per letter: enough for the rules to read a plain label.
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
  const PLAIN = ['Nutrition Information', 'Per 100 g', 'Energy 250 kcal', 'Protein 10 g', 'Carbohydrate 40 g', 'Fat 5.5 g'];

  it('reads a plain label (same as the Python rules)', () => {
    expect(parseLabel([pass([...PLAIN, 'Fibre 3 g'])])).toEqual({
      basis: 100,
      basisCheck: false,
      vals: { kcal: 250, protein: 10, carbs: 40, fat: 5.5, fibre: 3 },
      check: ['carbs', 'fat', 'fibre', 'kcal', 'protein'],
      flags: ['linear'],
    });
  });

  it('answers "not read", never an error, where the Python rules raise: fibre "<0.5 g" beside the four main numbers', () => {
    expect(parseLabel([pass([...PLAIN, 'Fibre <0.5 g'])])).toEqual({ basis: null, basisCheck: true, vals: {}, check: [], flags: [] });
  });

  it('every rule pattern builds (they are built on first use)', () => {
    expect(PyRe.all.length).toBeGreaterThan(40);
    for (const re of PyRe.all) expect(() => re.build()).not.toThrow();
  });

  it('reads nothing from no text', () => {
    expect(parseLabel([])).toEqual({ basis: null, basisCheck: true, vals: {}, check: [], flags: [] });
  });
});
