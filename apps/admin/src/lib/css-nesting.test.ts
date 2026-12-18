import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('..', import.meta.url);
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'));

/** A lost closing brace silently nests every later @media inside the block before it. */
describe('admin CSS blocks', () => {
  it.each(files)('%s closes every block, with @media only at the top level', (file) => {
    const css = readFileSync(new URL(file, root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    let depth = 0;
    for (const token of css.match(/@media|[{}]/g) ?? []) {
      if (token === '{') depth += 1;
      else if (token === '}') depth -= 1;
      else expect(depth).toBe(0);
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
  });
});
