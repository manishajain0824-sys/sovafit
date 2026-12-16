import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STICKERS } from '../../src/awards/catalogue';

// docs/design/animal-facts.md is the source of the fun facts in STICKERS (the info sheet on the Community card shows them).
// The doc names four stickers a little longer than the catalogue does.
const DOC_NAMES: Record<string, string> = {
  'Big Ben tower': 'Big Ben',
  'Chichén Itzá, El Castillo': 'Chichén Itzá',
  'Petra Treasury': 'Petra',
  'Great Pyramid of Giza': 'Great Pyramid',
};

const docRows = readFileSync(new URL('../../../../docs/design/animal-facts.md', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.startsWith('| '))
  .map((l) => l.split('|').map((c) => c.trim()))
  .map((c) => ({ name: DOC_NAMES[c[1]!] ?? c[1]!, fact: c[2]! }))
  .filter((r) => r.name !== 'Sticker' && !r.name.startsWith('---'));

describe('sticker fun facts', () => {
  it('every sticker in the catalogue has a fact', () => {
    for (const s of STICKERS) expect(s.fact.trim().length, s.key).toBeGreaterThan(0);
  });

  it('every fact in the doc is the catalogue fact for that sticker, word for word', () => {
    expect(docRows.length).toBeGreaterThanOrEqual(104);
    for (const r of docRows) {
      const sticker = STICKERS.find((s) => s.name === r.name);
      expect(sticker, `${r.name} is in the doc but not the catalogue`).toBeDefined();
      expect(sticker!.fact, r.name).toBe(r.fact);
    }
  });
});
