import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Edge Functions use a copy of this package (scripts/sync-functions-shared.sh). The copy script adds ".ts" to every
 * relative import, because Deno needs the extension. An import of a FOLDER ('./nutrition/label') then points at
 * nutrition/label.ts, which does not exist, and every function that imports this package fails to start
 * ("Module not found", 503). Vitest and the apps resolve folders, so nothing else notices. Write './folder/index'.
 */
const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

/** Relative module names in `from '…'`, `import '…'` and `import('…')`, in either kind of quote. */
function relativeImports(code: string): string[] {
  const found = code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]*)\1/g);
  return [...found].map((m) => m[2] ?? '');
}

describe('the Edge Functions copy of this package', () => {
  const files = sourceFiles(src);

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(relativeImports(readFileSync(join(src, 'index.ts'), 'utf8')).length).toBeGreaterThan(100);
  });

  it('every relative import names a file, never a folder, so it still resolves once ".ts" is added', () => {
    const broken = files.flatMap((file) =>
      relativeImports(readFileSync(file, 'utf8'))
        .filter((name) => {
          const target = resolve(dirname(file), name.endsWith('.ts') ? name : `${name}.ts`);
          return !existsSync(target) || !statSync(target).isFile();
        })
        .map((name) => `${relative(src, file)}: '${name}'`),
    );
    expect(broken).toEqual([]);
  });

  it('uses single quotes, the only kind the copy script rewrites', () => {
    const doubleQuoted = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*"(\.{1,2}\/[^"\n]*)"/g)].map((m) => `${relative(src, file)}: "${m[1]}"`),
    );
    expect(doubleQuoted).toEqual([]);
  });
});
