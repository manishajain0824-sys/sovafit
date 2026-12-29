import { mkdtemp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { build, checkWaiting, loadWaiting, parseWaiting, patchMigration, renderNames, keepRedPictures, parseFableCheck, parseShared, csvObjects, formatManifest, parseCsv, parseManifest, redObjectPaths, versionOf, selectExercises, type StatusRow } from './exercise-pictures-red';

const NONE = { waiting: {}, recheck: [] };

const row = (slug: string, picture: string, result = 'pass'): StatusRow => ({ slug, name: slug, picture, result });
const both = (slug: string, result = 'pass') => [row(slug, 'start', result), row(slug, 'end', result)];

// Encoding large pictures is slow on GitHub's runners (over vitest's 5 s limit beside the other picture suites), so test
// pictures are small unless the size is what the test checks. Only that test needs a longer limit.
const SMALL = { width: 160, height: 120 };
const LARGE = { width: 2000, height: 1000 };
const LARGE_PICTURES = { timeout: 20_000 };

describe('parseCsv', () => {
  it('handles quotes, commas inside quotes and a missing final newline', () => {
    expect(parseCsv('a,b\n1,"x, ""y"""\n2,z')).toEqual([['a', 'b'], ['1', 'x, "y"'], ['2', 'z']]);
    expect(csvObjects('a,b\r\n1,2\r\n')).toEqual([{ a: '1', b: '2' }]);
  });
});

describe('selectExercises', () => {
  const base = { builtIn: new Set(['A', 'B', 'C', 'D', 'caltracker:x']), waiting: new Map([['C', 'label differs']]), hasSource: () => true };
  it('takes only exercises whose pictures all pass, built-in, not on the waiting list', () => {
    const r = selectExercises({
      ...base,
      status: [...both('A'), ...both('B'), row('B', 'x'), ...both('C'), ...both('Z'), row('D', 'start'), row('D', 'end', 'redo')],
    });
    expect(r.include.map((e) => e.slug)).toEqual(['A', 'B']);
    const why = Object.fromEntries(r.skipped.map((s) => [s.slug, s.reason]));
    expect(why.C).toContain('waits');
    expect(why.Z).toContain('not a built-in');
    expect(why.D).toContain('end picture');
  });
  it('finds our own extras: status slug "burpee" is the built-in "caltracker:burpee"', () => {
    const r = selectExercises({ ...base, builtIn: new Set(['caltracker:burpee', 'caltracker:jj']), waiting: new Map([['jj', 'label differs']]), status: [...both('burpee'), ...both('jj')] });
    expect(r.include.map((i) => [i.slug, i.externalId])).toEqual([['burpee', 'caltracker:burpee']]);
    expect(r.skipped[0]!.reason).toContain('waits');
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
  it('are new paths under caltracker/red/, which the apps show, with the picture version in the name', () => {
    expect(redObjectPaths('caltracker:jumping-jack', 'abcdef0123')).toEqual([
      'caltracker/red/caltracker-jumping-jack/abcdef0123/0.webp',
      'caltracker/red/caltracker-jumping-jack/abcdef0123/0-thumb.webp',
      'caltracker/red/caltracker-jumping-jack/abcdef0123/1.webp',
      'caltracker/red/caltracker-jumping-jack/abcdef0123/1-thumb.webp',
    ]);
    expect(redObjectPaths('Pullups', 'abcdef0123').every((p) => p.startsWith('caltracker/red/'))).toBe(true);
    expect(() => redObjectPaths('A', '../x')).toThrow(/version/);
  });
  it('another picture gives another version, the same pictures the same', () => {
    expect(versionOf(['a', 'b'])).toBe(versionOf(['a', 'b']));
    expect(versionOf(['a', 'b'])).not.toBe(versionOf(['a', 'c']));
    expect(versionOf(['a', 'b'])).toMatch(/^[0-9a-f]{10}$/);
  });
});

describe('manifest', () => {
  it('round-trips', () => {
    const rows = [{ externalId: 'A', objectPath: 'caltracker/red/a/0.webp', bytes: 12, sha256: 'f'.repeat(64) }];
    expect(parseManifest(formatManifest(rows))).toEqual(rows);
  });
});

describe('build', () => {
  async function library(sizeOfA = SMALL) {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'red-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = (size: typeof SMALL) => sharp({ create: { ...size, channels: 3, background: '#c33' } }).png().toBuffer();
    const pictures = { A: await png(sizeOfA), B: await png(SMALL) };
    for (const s of ['A', 'B'] as const) for (const p of ['start', 'end']) await writeFile(path.join(lib, 'out', `${s}-${p}.png`), pictures[s]);
    await writeFile(path.join(lib, 'fable-check.md'), '| slug | OK / REDRAW | reason |\n|---|---|---|\n| zz | OK | x |\n');
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify([{ slug: 'A' }, { slug: 'B' }]));
    return lib;
  }
  const status = (slugs: string[]) => 'batch,slug,name,picture,result,redos,reason\n' + slugs.flatMap((s) => [`1,${s},${s},start,pass,0,`, `1,${s},${s},end,pass,0,`]).join('\n') + '\n';

  it('makes 1600/320 px WebP files and a manifest outside the library, and a rerun only adds', LARGE_PICTURES, async () => {
    const lib = await library(LARGE);
    const dest = await mkdtemp(path.join(os.tmpdir(), 'red-dest-'));
    await writeFile(path.join(lib, 'status.csv'), status(['A']));
    const first = await build({ waiting: NONE, library: lib, dest });
    expect(first.added).toEqual(['A']);
    const m1 = parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8'));
    expect(m1.map((m) => m.objectPath)).toEqual(redObjectPaths('A', versionOf(m1.filter((m) => !m.objectPath.endsWith('-thumb.webp')).map((m) => m.sha256))));
    const full = await sharp(await readFile(path.join(dest, 'files', m1[0]!.objectPath))).metadata();
    const thumb = await sharp(await readFile(path.join(dest, 'files', m1[1]!.objectPath))).metadata();
    expect([full.format, full.width]).toEqual(['webp', 1600]);
    expect(thumb.width).toBe(320);

    await writeFile(path.join(lib, 'status.csv'), status(['A', 'B']));
    const second = await build({ waiting: NONE, library: lib, dest });
    expect(second).toMatchObject({ added: ['B'], alreadyThere: ['A'] });
    const m2 = parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8'));
    expect(m2.slice(0, 4)).toEqual(m1);
    expect(m2).toHaveLength(8);
    const third = await build({ waiting: NONE, library: lib, dest });
    expect(third.added).toEqual([]);
    expect((JSON.parse(await readFile(path.join(dest, 'wave.json'), 'utf8')) as { external_id: string }[]).map((w) => w.external_id)).toEqual(['A', 'B']);
  });

  it('writes nothing in a dry run', async () => {
    const lib = await library();
    const dest = path.join(await mkdtemp(path.join(os.tmpdir(), 'red-dest-')), 'x');
    await writeFile(path.join(lib, 'status.csv'), status(['A']));
    expect((await build({ waiting: NONE, library: lib, dest, dryRun: true })).added).toEqual(['A']);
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

describe('holds, shared pictures and Fable check', () => {
  const base = { builtIn: new Set(['H', 'A', 'S', 'P']), waiting: new Map<string, string>(), hasSource: () => true };
  it('takes a single hold picture, but never guesses a lone start picture is a hold', () => {
    const r = selectExercises({ ...base, status: [row('H', 'hold'), row('P', 'start')] });
    expect(r.include).toEqual([{ slug: 'H', externalId: 'H', name: 'H', pictures: ['hold'] }]);
    expect(r.skipped[0]!.slug).toBe('P');
  });
  it('lets an exercise share another one\'s pictures, only when that one is included', () => {
    const ok = selectExercises({ ...base, status: both('A'), shared: new Map([['S', 'A']]) });
    expect(ok.include.map((i) => [i.slug, i.sameAs])).toEqual([['A', undefined], ['S', 'A']]);
    const no = selectExercises({ ...base, status: both('A', 'redo'), shared: new Map([['S', 'A']]) });
    expect(no.include).toEqual([]);
    expect(no.skipped.find((s) => s.slug === 'S')!.reason).toContain('not included');
  });
  it('leaves out a REDRAW, reads the table strictly and fails closed', () => {
    expect(selectExercises({ ...base, status: both('A'), redraw: new Set(['A']) }).skipped[0]!.reason).toContain('REDRAW');
    const doc = (rows: string) => `# t\n| slug | OK / REDRAW | reason |\n|---|---|---|\n${rows}\n\ntext | with | pipes`;
    expect([...parseFableCheck(doc('| A | OK (KEEP) | fine |\n| `caltracker:jj` | REDRAW | colour |\n| B, C | REDRAW | x |\n| D | not drawn yet | - |'))]).toEqual(['jj', 'B', 'C']);
    expect(() => parseFableCheck(doc('| A | maybe | x |'))).toThrow(/line 4/);
    expect(() => parseFableCheck('# nothing here')).toThrow(/no "\| slug/);
  });
  it('reads shared.csv strictly', () => {
    expect(parseShared('slug,same_as\nS,A\n').get('S')).toBe('A');
    expect(() => parseShared('slug,same_as\nS,\n')).toThrow();
    expect(() => parseShared('slug,same_as\nS,A\nS,B\n')).toThrow();
  });
  it('builds a hold as one picture and a shared exercise without copies, and stops on a bad fable-check.md', async () => {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'red-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = await sharp({ create: { ...SMALL, channels: 3, background: '#c33' } }).png().toBuffer();
    await writeFile(path.join(lib, 'out', 'H-hold.png'), png);
    await writeFile(path.join(lib, 'status.csv'), 'batch,slug,name,picture,result,redos,reason_for_redo\n1,H,H,hold,pass,0,\n');
    await writeFile(path.join(lib, 'fable-check.md'), '| slug | OK / REDRAW | reason |\n|---|---|---|\n| zz | OK | x |\n');
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify([{ slug: 'H' }, { slug: 'S' }]));
    await writeFile(path.join(lib, 'shared.csv'), 'slug,same_as\nS,H\n');
    const dest = await mkdtemp(path.join(os.tmpdir(), 'red-dest-'));
    const r = await build({ waiting: NONE, library: lib, dest });
    expect([r.two, r.one, r.shared]).toEqual([0, 1, 1]);
    expect(parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8')).map((m) => m.objectPath)).toEqual(expect.arrayContaining([expect.stringMatching(/^caltracker\/red\/h\/[0-9a-f]{10}\/0\.webp$/)]));
    const wave = JSON.parse(await readFile(path.join(dest, 'wave.json'), 'utf8')) as { external_id: string; paths: string[] }[];
    const hp = wave[0]!.paths;
    expect(hp).toHaveLength(1);
    expect(hp[0]).toMatch(/^caltracker\/red\/h\/[0-9a-f]{10}\/0\.webp$/);
    expect(wave).toEqual([{ external_id: 'H', paths: hp }, { external_id: 'S', paths: hp }]);
    await writeFile(path.join(lib, 'fable-check.md'), '| slug | v | r |\n| H | REDRAWW | x |');
    await expect(build({ waiting: NONE, library: lib, dest, dryRun: true })).rejects.toThrow(/cannot be read/);
  });
});

describe('batches', () => {
  it('only takes the listed batches', async () => {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'red-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = await sharp({ create: { ...SMALL, channels: 3, background: '#c33' } }).png().toBuffer();
    for (const s of ['A', 'B']) for (const p of ['start', 'end']) await writeFile(path.join(lib, 'out', `${s}-${p}.png`), png);
    const line = (b: number, s: string, p: string) => `${b},${s},${s},${p},pass,0,`;
    await writeFile(path.join(lib, 'status.csv'), ['batch,slug,name,picture,result,redos,reason_for_redo', line(1, 'A', 'start'), line(1, 'A', 'end'), line(3, 'B', 'start'), line(3, 'B', 'end')].join('\n') + '\n');
    await writeFile(path.join(lib, 'fable-check.md'), '| slug | OK / REDRAW | reason |\n|---|---|---|\n| zz | OK | x |\n');
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify([{ slug: 'A' }, { slug: 'B' }]));
    const dest = await mkdtemp(path.join(os.tmpdir(), 'red-dest-'));
    expect((await build({ waiting: NONE, library: lib, dest, batches: ['1', '2'] })).added).toEqual(['A']);
  });
});

describe('the one waiting list', () => {
  it('stops on a name that is not in status.csv, and reads both spellings of our own extras', () => {
    const f = parseWaiting('{"waiting":{"caltracker:jj":"why"},"recheck":["caltracker:twist"]}');
    expect(f).toEqual({ waiting: { jj: 'why' }, recheck: ['twist'] });
    expect(() => checkWaiting(f, new Set(['jj', 'twist']))).not.toThrow();
    expect(() => checkWaiting(f, new Set(['twist']))).toThrow(/jj/);
    expect(() => checkWaiting(f, new Set(['jj']))).toThrow(/twist/);
  });
  it('a rerun removes the files of an exercise that now waits, and replaces a redrawn picture', async () => {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'red-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = (background: string) => sharp({ create: { ...SMALL, channels: 3, background } }).png().toBuffer();
    for (const s of ['A', 'B']) for (const p of ['start', 'end']) await writeFile(path.join(lib, 'out', `${s}-${p}.png`), await png('#c33'));
    await writeFile(path.join(lib, 'status.csv'), 'batch,slug,name,picture,result,redos,reason_for_redo\n1,A,A,start,pass,0,\n1,A,A,end,pass,0,\n1,B,B,start,pass,0,\n1,B,B,end,pass,0,\n');
    await writeFile(path.join(lib, 'fable-check.md'), '| slug | OK / REDRAW | reason |\n|---|---|---|\n| zz | OK | x |\n');
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify([{ slug: 'A' }, { slug: 'B' }]));
    const dest = await mkdtemp(path.join(os.tmpdir(), 'red-dest-'));
    const files = async () => (await readdir(path.join(dest, 'files'), { recursive: true })).filter((f) => f.endsWith('.webp')).sort();
    const shas = async () => new Map(parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8')).map((m) => [m.objectPath, m.sha256]));
    await build({ waiting: NONE, library: lib, dest });
    const first = await shas();
    await writeFile(path.join(lib, 'out', 'A-end.png'), await png('#3c3'));
    const waiting = { waiting: { B: 'being redrawn' }, recheck: [] };
    const dry = await build({ waiting, library: lib, dest, dryRun: true });
    expect([dry.redrawn, dry.removed, (await files()).length]).toEqual([['A'], ['B'], 8]);
    const r = await build({ waiting, library: lib, dest });
    expect([r.added, r.redrawn, r.removed]).toEqual([[], ['A'], ['B']]);
    expect(r.changedDrawings).toEqual(['A']);
    const second = await shas();
    expect([...second.keys()].sort()).toEqual(await files());
    expect(second.size).toBe(4);
    // The redrawn picture got a NEW path: none of the old paths is reused for a different picture.
    expect([...second.keys()].filter((k) => first.has(k))).toEqual([]);
  });
  it('rejects a bad file', () => {
    expect(() => parseWaiting('{"waiting":{"A":""},"recheck":[]}')).toThrow(/reason/);
    expect(() => parseWaiting('{"waiting":{}}')).toThrow();
  });
  it('writes the names file: sorted, holds and rechecks marked, waiting with reasons', () => {
    const md = renderNames({
      included: [{ name: 'Zebra', slug: 'Z', pictures: 2 }, { name: 'Plank', slug: 'P', pictures: 1 }, { name: 'Bench', slug: 'B', pictures: 2 }],
      waiting: [{ name: 'Deadlift', reason: 'being redrawn' }],
      recheck: new Set(['B']),
    });
    expect(md.indexOf('Bench (being rechecked)')).toBeLessThan(md.indexOf('Plank (one picture, a hold)'));
    expect(md).toContain('# Wave 1: exercises that get the new red-muscle pictures (3)');
    expect(md).toContain('- Deadlift: being redrawn');
  });
  it('patches the migration list and nothing else', () => {
    const sql = 'before\nperform f(\'w\', $wave$[\n  {"external_id": "old", "paths": ["x"]}\n]$wave$::jsonb);\nafter';
    const out = patchMigration(sql, [{ external_id: 'A', paths: ['caltracker/red/a/0.webp'] }]);
    expect(out).toBe('before\nperform f(\'w\', $wave$[\n  {"external_id": "A", "paths": ["caltracker/red/a/0.webp"]}\n]$wave$::jsonb);\nafter');
    expect(() => patchMigration('nothing', [])).toThrow();
  });
  it('the committed migration lists nobody who waits, and only caltracker/red/ paths', async () => {
    const { waiting } = await loadWaiting();
    expect(Object.keys(waiting)).toEqual(expect.arrayContaining(['Close-Grip_Barbell_Bench_Press', 'Barbell_Deadlift']));
    const sql = readFileSync(new URL('../supabase/migrations/20261224145000_exercise_pictures_red.sql', import.meta.url), 'utf8');
    const block = sql.slice(sql.indexOf('$wave$[\n'), sql.indexOf(']$wave$'));
    const rows = [...block.matchAll(/"external_id": "([^"]+)", "paths": \[([^\]]+)\]/g)];
    expect(rows.length).toBeGreaterThan(0);
    for (const [, id, paths] of rows) {
      expect(Object.keys(waiting).map((k) => k.replace(/^/, '')), id).not.toContain(id!.replace(/^caltracker:/, ''));
      expect(paths!.split(', ').every((p) => p.startsWith('"caltracker/red/'))).toBe(true);
    }
  });
});
