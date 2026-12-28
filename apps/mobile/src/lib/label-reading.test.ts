import { parseLabel } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { labelPassesFromJson } from './label-reading';

const q = (x: number, y: number, w: number, h = 20) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const word = (t: string, x: number, y: number, w = 60) => ({ t, q: q(x, y, w) });
const line = (y: number, ...ws: ReturnType<typeof word>[]) => ({ t: ws.map((w) => w.t).join(' '), c: 0.5, q: q(ws[0].q[0][0], y, 400), w: ws });

describe('labelPassesFromJson', () => {
  it("turns the reader's JSON into passes the label rules read", () => {
    const reading = {
      deg: 0.4,
      keys: 4,
      turned: 0,
      passes: [
        {
          px: 0,
          lines: [
            line(0, word('Nutrition', 0, 0), word('per', 200, 0), word('100', 260, 0), word('g', 330, 0)),
            line(30, word('Energy', 0, 30), word('400', 260, 30), word('kcal', 330, 30)),
            line(60, word('Protein', 0, 60), word('10', 260, 60), word('g', 330, 60)),
            line(90, word('Carbohydrate', 0, 90, 120), word('60', 260, 90), word('g', 330, 90)),
            line(120, word('Fat', 0, 120), word('13', 260, 120), word('g', 330, 120)),
          ],
        },
      ],
    };
    const passes = labelPassesFromJson(JSON.stringify(reading));
    expect(passes).toHaveLength(1);
    expect(passes[0].lines).toHaveLength(5);
    expect(passes[0].lines[1]).toEqual({ t: 'Energy 400 kcal', c: 0.5, q: q(0, 30, 400), w: [word('Energy', 0, 30), word('400', 260, 30), word('kcal', 330, 30)] });
    // The rules accept it as it is.
    expect(() => parseLabel(passes)).not.toThrow();
  });

  it.each(['', 'not json', 'null', '[]', '{}', '{"passes":7}', '{"passes":[7,null,{"lines":"x"}]}'])('gives no passes for %j', (raw) => {
    expect(labelPassesFromJson(raw)).toEqual([]);
  });

  it('leaves out lines and words that are not shaped like a reading, and keeps the rest', () => {
    const good = line(0, word('Fat', 0, 0), word('13', 260, 0));
    const raw = JSON.stringify({
      passes: [
        {
          lines: [
            good,
            { t: 'no corners' },
            { t: 5, q: q(0, 0, 10), w: [] },
            { t: 'three corners', q: q(0, 0, 10).slice(0, 3), w: [] },
            { t: 'not a number', q: [[0, 0], [1, 0], [1, 'x'], [0, 1]], w: [] },
            { t: 'infinite', q: [[0, 0], [1, 0], [1, null], [0, 1]], w: [] },
            { t: 'bad word', q: q(0, 40, 100), w: [word('ok', 0, 40), { t: 'x' }, { q: q(0, 0, 1) }, 3] },
            { t: 'words missing', q: q(0, 80, 100) },
          ],
        },
      ],
    });
    const [pass] = labelPassesFromJson(raw);
    expect(pass.lines.map((l) => l.t)).toEqual(['Fat 13', 'bad word', 'words missing']);
    expect(pass.lines[1].w).toEqual([word('ok', 0, 40)]);
    expect(pass.lines[2].w).toEqual([]);
    expect(pass.lines[2]).not.toHaveProperty('c');
  });
});
