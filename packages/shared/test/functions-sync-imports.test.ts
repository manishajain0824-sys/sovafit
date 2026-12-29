import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Edge Functions use a copy of this package (scripts/sync-functions-shared.sh). Deno needs the file extension on
 * every relative import, so the copy script adds ".ts", but only to `from '…'` in single quotes, once per line.
 * What it cannot repair makes every function that imports this package fail to start ("Module not found", 503),
 * while Vitest and the apps notice nothing:
 *   - a FOLDER import ('./nutrition/label' becomes nutrition/label.ts, which does not exist): write './folder/index';
 *   - `import './x'` and `import('./x')`, double quotes, a second `from` on one line: left without ".ts".
 *   - a bare '.' or '..' (the folder's index): left as it is.
 * The test applies the script's own rewrite, then every relative import must name an existing .ts file.
 */
const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src');

/** The copy script's two sed rules, line by line (sed replaces the first match on a line). */
function afterCopy(code: string): string {
  return code
    .split('\n')
    .map((line) => line.replace(/(from '\.{1,2}\/[^']*)'/, "$1.ts'").replace(/\.ts\.ts'/, ".ts'"))
    .join('\n');
}

/** Relative module names in `from '…'`, `import '…'` and `import('…')`, in either kind of quote; also a bare '.' or '..'. */
function relativeImports(code: string): string[] {
  const found = code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}(?:\/[^'"\n]*)?)\1/g);
  return [...found].map((m) => m[2] ?? '');
}

/** The imports of one file that Deno could not load from the copy. `isFile` answers for a path beside the file. */
function brokenInCopy(code: string, isFile: (name: string) => boolean): string[] {
  return relativeImports(afterCopy(code)).filter((name) => !name.endsWith('.ts') || !isFile(name));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('what the copy script can and cannot repair', () => {
  const allThere = () => true;

  it('a plain import of a file is fine', () => {
    expect(brokenInCopy("export { a } from './a';\nimport type { B } from '../b/index';", allThere)).toEqual([]);
    expect(brokenInCopy("export { a } from './a.ts';", allThere)).toEqual([]);
  });

  it('a folder import is caught: its ".ts" file does not exist', () => {
    const isFile = (name: string) => name !== './nutrition/label.ts';
    expect(brokenInCopy("export { readLabel } from './nutrition/label';", isFile)).toEqual(['./nutrition/label.ts']);
    expect(brokenInCopy("export { readLabel } from './nutrition/label/index';", isFile)).toEqual([]);
  });

  it("import './x' and import('./x') are caught: the script leaves them without \".ts\"", () => {
    expect(brokenInCopy("import './setup';", allThere)).toEqual(['./setup']);
    expect(brokenInCopy("const m = await import('./lazy');", allThere)).toEqual(['./lazy']);
    expect(brokenInCopy("type T = typeof import('../types');", allThere)).toEqual(['../types']);
  });

  it("a bare '.' or '..' is caught: the script does not touch it and Deno cannot load a folder", () => {
    expect(brokenInCopy("export * from '..';", allThere)).toEqual(['..']);
    expect(brokenInCopy("import { a } from '.';", allThere)).toEqual(['.']);
    expect(brokenInCopy("const m = await import('..');", allThere)).toEqual(['..']);
  });

  it('double quotes and a second import on one line are caught', () => {
    expect(brokenInCopy('export { a } from "./a";', allThere)).toEqual(['./a']);
    expect(brokenInCopy("import { a } from './a'; import { b } from './b';", allThere)).toEqual(['./b']);
  });
});

describe('the Edge Functions copy of this package', () => {
  const files = sourceFiles(src);

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(relativeImports(readFileSync(join(src, 'index.ts'), 'utf8')).length).toBeGreaterThan(100);
  });

  it('every relative import still names a file after the copy', () => {
    const broken = files.flatMap((file) => {
      const isFile = (name: string) => {
        const target = resolve(dirname(file), name);
        return existsSync(target) && statSync(target).isFile();
      };
      return brokenInCopy(readFileSync(file, 'utf8'), isFile).map((name) => `${relative(src, file)}: '${name}'`);
    });
    expect(broken).toEqual([]);
  });
});
