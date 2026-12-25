import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { build, keepRedPictures, csvObjects, formatManifest, parseCsv, parseManifest, redObjectPaths, selectExercises, type StatusRow } from './exercise-pictures-red';

const row = (slug: string, picture: string, result = 'pass'): StatusRow => ({ slug, name: slug, picture, result });
const both = (slug: string, result = 'pass') => [row(slug, 'start', result), row(slug, 'end', result)];

describe('parseCsv', () => {
  it('handles quotes, commas inside quotes and a missing final newline', () => {
    expect(parseCsv('a,b\n1,"x, ""y"""\n2,z')).toEqual([['a', 'b'], ['1', 'x, "y"'], ['2', 'z']]);
    expect(csvObjects('a,b\r\n1,2\r\n')).toEqual([{ a: '1', b: '2' }]);
  });
});

describe('selectExercises', () => {
  const base = { builtIn: new Set(['A', 'B', 'C', 'D', 'caltracker:x']), mismatch: new Set(['C']), hasSource: () => true };
  it('takes only exercises whose pictures all pass, built-in, not in the mismatch list', () => {
    const r = selectExercises({
      ...base,
      status: [...both('A'), ...both('B'), row('B', 'x'), ...both('C'), ...both('Z'), row('D', 'start'), row('D', 'end', 'redo')],
    });
    expect(r.include.map((e) => e.slug)).toEqual(['A', 'B']);
    expect(Object.fromEntries(r.skipped.map((s) => [s.slug, s.reason]))).toMatchObject({
      C: expect.stringContaining('library-mismatch'),
      Z: expect.stringContaining('not a built-in'),
      D: expect.stringContaining('end picture'),
    });
  });
  it('leaves out an exercise with only one picture or a missing file', () => {
    expect(selectExercises({ ...base, status: [row('A', 'start')] }).include).toEqual([]);
    expect(selectExercises({ ...base, status: both('A'), hasSource: (_s, p) => p === 'start' }).skipped[0]!.reason).toContain('missing');
  });
  it('never lets two slugs share a folder', () => {
    const r = selectExercises({ ...base, builtIn: new Set(['a_b', 'a-b']), status: [...both('a_b'), ...both('a-b')] });
    expect(r.include).toHaveLength(1);
    expect(r.skipped).toHaveLength(1);
  });
});

describe('redObjectPaths', () => {
  it('are new paths under caltracker/red/, which the apps show, never the old caltracker/<folder>/', () => {
    expect(redObjectPaths('caltracker:jumping-jack')).toEqual([
      'caltracker/red/caltracker-jumping-jack/0.webp',
      'caltracker/red/caltracker-jumping-jack/0-thumb.webp',
      'caltracker/red/caltracker-jumping-jack/1.webp',
      'caltracker/red/caltracker-jumping-jack/1-thumb.webp',
    ]);
    expect(redObjectPaths('Pullups').every((p) => p.startsWith('caltracker/red/'))).toBe(true);
  });
});

describe('manifest', () => {
  it('round-trips', () => {
    const rows = [{ externalId: 'A', objectPath: 'caltracker/red/a/0.webp', bytes: 12, sha256: 'f'.repeat(64) }];
    expect(parseManifest(formatManifest(rows))).toEqual(rows);
  });
});

describe('build', () => {
  async function library() {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'red-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#c33' } }).png().toBuffer();
    for (const s of ['A', 'B']) for (const p of ['start', 'end']) await writeFile(path.join(lib, 'out', `${s}-${p}.png`), png);
    await writeFile(path.join(lib, 'library-mismatch.csv'), 'exercise,slug\n');
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify([{ slug: 'A' }, { slug: 'B' }]));
    return lib;
  }
  const status = (slugs: string[]) => 'batch,slug,name,picture,result,redos,reason\n' + slugs.flatMap((s) => [`1,${s},${s},start,pass,0,`, `1,${s},${s},end,pass,0,`]).join('\n') + '\n';

  it('makes 1600/320 px WebP files and a manifest outside the library, and a rerun only adds', async () => {
    const lib = await library();
    const dest = await mkdtemp(path.join(os.tmpdir(), 'red-dest-'));
    await writeFile(path.join(lib, 'status.csv'), status(['A']));
    const first = await build({ library: lib, dest });
    expect(first.added).toEqual(['A']);
    const m1 = parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8'));
    expect(m1.map((m) => m.objectPath)).toEqual(redObjectPaths('A'));
    const full = await sharp(await readFile(path.join(dest, 'files', m1[0]!.objectPath))).metadata();
    const thumb = await sharp(await readFile(path.join(dest, 'files', m1[1]!.objectPath))).metadata();
    expect([full.format, full.width]).toEqual(['webp', 1600]);
    expect(thumb.width).toBe(320);

    await writeFile(path.join(lib, 'status.csv'), status(['A', 'B']));
    const second = await build({ library: lib, dest });
    expect(second).toMatchObject({ added: ['B'], alreadyThere: ['A'] });
    const m2 = parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8'));
    expect(m2.slice(0, 4)).toEqual(m1);
    expect(m2).toHaveLength(8);
    const third = await build({ library: lib, dest });
    expect(third.added).toEqual([]);
    expect(JSON.parse(await readFile(path.join(dest, 'wave.json'), 'utf8')).map((w: { external_id: string }) => w.external_id)).toEqual(['A', 'B']);
  });

  it('writes nothing in a dry run', async () => {
    const lib = await library();
    const dest = path.join(await mkdtemp(path.join(os.tmpdir(), 'red-dest-')), 'x');
    await writeFile(path.join(lib, 'status.csv'), status(['A']));
    expect((await build({ library: lib, dest, dryRun: true })).added).toEqual(['A']);
    await expect(readFile(path.join(dest, 'manifest.tsv'))).rejects.toThrow();
  });
});

describe('keepRedPictures', () => {
  const red = ['caltracker/red/a/0.webp', 'caltracker/red/a/1.webp'];
  it('keeps red pictures on a re-import, otherwise takes what the import computed', () => {
    expect(keepRedPictures(red, ['caltracker/a/0.webp'])).toEqual(red);
    expect(keepRedPictures(['caltracker/a/0.webp'], ['x'])).toEqual(['x']);
    expect(keepRedPictures(['caltracker/red/a/0.webp', 'free-exercise-db/a/1.webp'], ['x'])).toEqual(['x']);
    expect(keepRedPictures(undefined, ['x'])).toEqual(['x']);
    expect(keepRedPictures([], ['x'])).toEqual(['x']);
  });
});
