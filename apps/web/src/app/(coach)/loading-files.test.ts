import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A loading.tsx also covers every route below it, so a list's shapes must not sit above its detail pages.
const root = dirname(fileURLToPath(import.meta.url));
const files = (readdirSync(root, { recursive: true }) as string[]).map((f) => f.split('\\').join('/'));
const named = (name: string) => files.filter((f) => f === name || f.endsWith(`/${name}`)).map((f) => dirname(f));

describe('coach loading screens', () => {
  const loading = named('loading.tsx');
  const pages = named('page.tsx');

  it.each(['clients/(list)', 'programs/(list)', 'planner', 'meals', 'nutrition/plans/(list)'])('%s has one', (dir) => {
    expect(loading).toContain(dir);
  });

  it('none is inherited by a page with another shape', () => {
    // A meal's view, edit and new pages share one panel shape.
    const inherited = pages.flatMap((page) =>
      loading.filter((l) => l !== 'meals' && l !== page && !relative(join(root, l), join(root, page)).startsWith('..')).map((l) => `${l} -> ${page}`),
    );
    expect(inherited).toEqual([]);
  });
});
