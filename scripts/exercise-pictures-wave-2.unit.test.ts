import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { keepRedPictures, parseManifest } from './exercise-pictures-red';
import { buildWave2, checkExcluded, composeWave, expectedFileCount, matchSlugs, nameDifferences, orderPaths, parseWaveList, reuseSources, HELD_BACK, SWAP_ORDER, WAVE_3_RELEASED, waveSettings, WAVE_4_KEPT_OUT } from './exercise-pictures-wave-2';

// Nothing here checks a picture's size, so the pictures are small: encoding large ones is slow on GitHub's runners.
const SMALL = { width: 160, height: 80 };

describe('parseWaveList', () => {
  it('reads quoted names and refuses a bad picture kind or a repeated slug', () => {
    expect(parseWaveList('slug,name,pictures\nA,"Run, Treadmill",hold\nB,B,reuse\n')).toEqual([
      { slug: 'A', name: 'Run, Treadmill', pictures: 'hold' },
      { slug: 'B', name: 'B', pictures: 'reuse' },
    ]);
    expect(() => parseWaveList('slug,name,pictures\nA,A,both\n')).toThrow(/bad row/);
    expect(() => parseWaveList('slug,name,pictures\nA,A,hold\ncaltracker:A,A,hold\n')).toThrow(/twice/);
  });
});

describe('matchSlugs', () => {
  const ids = new Set(['Plain_Id', 'caltracker:hip-thrust-machine', 'dup', 'caltracker:dup']);
  it('matches a slug with or without the caltracker: prefix to the one real external_id', () => {
    const m = matchSlugs(['Plain_Id', 'hip-thrust-machine', 'caltracker:hip-thrust-machine'], ids);
    expect([...m.values()]).toEqual(['Plain_Id', 'caltracker:hip-thrust-machine', 'caltracker:hip-thrust-machine']);
  });
  it('stops and lists every slug that matches none or several', () => {
    expect(() => matchSlugs(['nope', 'dup', 'Plain_Id'], ids)).toThrow(/nope \(matches none\); dup \(matches dup and caltracker:dup\)/);
  });
});

describe('nameDifferences', () => {
  it('reports a list name that is not the library name', () => {
    const rows = parseWaveList('slug,name,pictures\nA,Alpha,hold\nB,Beta,hold\n');
    expect(nameDifferences(rows, new Map([['A', 'A'], ['B', 'B']]), new Map([['A', 'Alpha'], ['B', 'Beta 2']]))).toEqual([{ slug: 'B', list: 'Beta', library: 'Beta 2' }]);
  });
});

describe('checkExcluded', () => {
  const names = new Map([['A', 'Alpha'], ['caltracker:jumping-jack', 'Jumping Jack'], ['W', 'Wave One']]);
  it('passes a clean list', () => expect(() => checkExcluded({ ids: ['A'], names, coachNames: ['Other'], wave1: new Set(['W']) })).not.toThrow());
  it('stops on a held-back, coach-made or wave-1 exercise', () => {
    expect(HELD_BACK).toHaveLength(6);
    expect(() => checkExcluded({ ids: ['caltracker:jumping-jack'], names, coachNames: [], wave1: new Set() })).toThrow(/held back/);
    expect(() => checkExcluded({ ids: ['A'], names, coachNames: [' alpha '], wave1: new Set() })).toThrow(/coach-made/);
    expect(() => checkExcluded({ ids: ['W'], names, coachNames: [], wave1: new Set(['caltracker:W']) })).toThrow(/earlier wave/);
  });
});

describe('reuseSources', () => {
  it('takes the source recorded in status.csv and lists a reuse row without one', () => {
    const list = parseWaveList('slug,name,pictures\nA,A,reuse\ncaltracker:B,B,reuse\nC,C,reuse\nD,D,hold\n');
    const status = [
      { slug: 'A', picture: 'reuse', result: 'reuse of Src_A' },
      { slug: 'B', picture: 'reuse', result: 'reuse of dumbbell-x' },
      { slug: 'C', picture: 'reuse', result: 'pass' },
    ];
    const r = reuseSources(list, status);
    expect([...r.sources]).toEqual([['A', 'Src_A'], ['caltracker:B', 'dumbbell-x']]);
    expect(r.unknown).toEqual(['C']);
  });
});

describe('the swap', () => {
  it('lists the rope triceps extension and reverses only its pictures', () => {
    expect(SWAP_ORDER).toEqual(['Triceps_Overhead_Extension_with_Rope']);
    expect(orderPaths('Triceps_Overhead_Extension_with_Rope', ['s/0.webp', 's/1.webp'])).toEqual(['s/1.webp', 's/0.webp']);
    expect(orderPaths('Machine_Bench_Press', ['s/0.webp', 's/1.webp'])).toEqual(['s/0.webp', 's/1.webp']);
  });
});

describe('composeWave', () => {
  const list = parseWaveList('slug,name,pictures\nA,A,start+end\nTriceps_Overhead_Extension_with_Rope,T,reuse\nR2,R2,reuse\nR3,R3,reuse\nR4,R4,reuse\nH,H,hold\n');
  const ids = new Map(list.map((r) => [r.slug, r.slug]));
  const own = new Map([['A', ['a/0.webp', 'a/1.webp']], ['H', ['h/0.webp']]]);
  const wave1 = new Map([['Cable_Rope_Overhead_Triceps_Extension', ['c/0.webp', 'c/1.webp']]]);
  const sources = new Map([['Triceps_Overhead_Extension_with_Rope', 'Cable_Rope_Overhead_Triceps_Extension'], ['R2', 'A'], ['R3', 'Nowhere']]);
  const sourceIds = new Map([['Cable_Rope_Overhead_Triceps_Extension', 'Cable_Rope_Overhead_Triceps_Extension'], ['A', 'A'], ['Nowhere', 'Nowhere']]);
  const r = composeWave({ list, ids, own, wave1, sources, sourceIds });
  it('swaps the rope exercise copied from wave 1 and keeps the source order for the others', () => {
    const byId = Object.fromEntries(r.wave.map((w) => [w.external_id, w.paths]));
    expect(byId.Triceps_Overhead_Extension_with_Rope).toEqual(['c/1.webp', 'c/0.webp']);
    expect(byId.R2).toEqual(['a/0.webp', 'a/1.webp']);
    expect(byId.A).toEqual(['a/0.webp', 'a/1.webp']);
    expect(byId.H).toEqual(['h/0.webp']);
  });
  it('leaves out and names a reuse row with no recorded source or a source in neither wave', () => {
    expect(r.noSource.map((n) => n.slug)).toEqual(['R3', 'R4']);
    expect(r.wave.map((w) => w.external_id)).not.toContain('R3');
  });
});

describe('expectedFileCount and buildWave2', () => {
  it('counts a picture and a preview for each own picture', () => {
    expect(expectedFileCount(new Map([['A', ['a/0.webp', 'a/1.webp']], ['H', ['h/0.webp']]]))).toBe(6);
  });

  async function fixture() {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'w2-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = await sharp({ create: { ...SMALL, channels: 3, background: '#c33' } }).png().toBuffer();
    const png2 = await sharp({ create: { ...SMALL, channels: 3, background: '#33c' } }).png().toBuffer();
    for (const s of ['Alpha']) { await writeFile(path.join(lib, 'out', `${s}-start.png`), png); await writeFile(path.join(lib, 'out', `${s}-end.png`), png2); }
    await writeFile(path.join(lib, 'out', 'plank-hold.png'), png);
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify(['Alpha', 'caltracker:plank', 'Reuse_Me', 'Triceps_Overhead_Extension_with_Rope', 'Rope_Src', 'Old1'].map((slug) => ({ slug, name: slug }))));
    await writeFile(path.join(lib, 'coach-made.json'), JSON.stringify([{ name: 'Mine' }]));
    await writeFile(path.join(lib, 'wave-2-list.csv'), 'slug,name,pictures\nAlpha,Alpha,start+end\nplank,caltracker:plank,hold\nReuse_Me,Reuse_Me,reuse\nTriceps_Overhead_Extension_with_Rope,Triceps_Overhead_Extension_with_Rope,reuse\n');
    await writeFile(path.join(lib, 'status.csv'), 'batch,slug,name,picture,result,redos,reason\n3,Reuse_Me,Reuse_Me,reuse,reuse of Alpha,0,\n3,Triceps_Overhead_Extension_with_Rope,x,reuse,reuse of Rope_Src,0,\n');
    const w1 = await mkdtemp(path.join(os.tmpdir(), 'w2-w1-'));
    await writeFile(path.join(w1, 'wave.json'), JSON.stringify([{ external_id: 'Rope_Src', paths: ['caltracker/red/rope/v1/0.webp', 'caltracker/red/rope/v1/1.webp'] }, { external_id: 'Old1', paths: ['caltracker/red/old1/v1/0.webp'] }]));
    return { lib, w1, dest: path.join(await mkdtemp(path.join(os.tmpdir(), 'w2-dest-')), 'out') };
  }

  it('builds own pictures, reuses sources, swaps the rope exercise, and a short manifest is detectable', async () => {
    const { lib, w1, dest } = await fixture();
    const r = await buildWave2({ library: lib, dest, wave1Dir: w1 });
    expect(r.wave.map((w) => w.external_id)).toEqual(['Alpha', 'caltracker:plank', 'Reuse_Me', 'Triceps_Overhead_Extension_with_Rope']);
    const manifest = parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8'));
    expect(manifest).toHaveLength(6);
    expect(r.files).toBe(6);
    const w = JSON.parse(await readFile(path.join(dest, 'wave.json'), 'utf8')) as { external_id: string; paths: string[] }[];
    expect(w[2]!.paths).toEqual(w[0]!.paths);
    expect(w[3]!.paths).toEqual(['caltracker/red/rope/v1/1.webp', 'caltracker/red/rope/v1/0.webp']);
    const again = await buildWave2({ library: lib, dest, wave1Dir: w1 });
    expect([again.added, again.alreadyThere]).toEqual([0, 6]);
  });

  it('refuses the wave-1 folder as destination, a held-back exercise and an unknown slug', async () => {
    const { lib, w1, dest } = await fixture();
    await expect(buildWave2({ library: lib, dest: w1, wave1Dir: w1 })).rejects.toThrow(/earlier wave folder/);
    await writeFile(path.join(lib, 'wave-2-list.csv'), 'slug,name,pictures\nnope,nope,hold\n');
    await expect(buildWave2({ library: lib, dest, wave1Dir: w1 })).rejects.toThrow(/matches none/);
    await writeFile(path.join(lib, 'wave-2-list.csv'), 'slug,name,pictures\nOld1,Old1,hold\n');
    await expect(buildWave2({ library: lib, dest, wave1Dir: w1 })).rejects.toThrow(/earlier wave/);
  });

  it('lists a reuse row without a recorded source and leaves it out', async () => {
    const { lib, w1, dest } = await fixture();
    await writeFile(path.join(lib, 'status.csv'), 'batch,slug,name,picture,result,redos,reason\n');
    const r = await buildWave2({ library: lib, dest, wave1Dir: w1 });
    expect(r.noSource.map((n) => n.slug)).toEqual(['Reuse_Me', 'Triceps_Overhead_Extension_with_Rope']);
    expect(r.wave).toHaveLength(2);
  });
});

describe('wave 3 (extra rows, released exercises, earlier waves, drawings without an exercise)', () => {
  async function fixture3() {
    const lib = await mkdtemp(path.join(os.tmpdir(), 'w3-lib-'));
    await mkdir(path.join(lib, 'out'));
    const png = await sharp({ create: { ...SMALL, channels: 3, background: '#c33' } }).png().toBuffer();
    const png2 = await sharp({ create: { ...SMALL, channels: 3, background: '#33c' } }).png().toBuffer();
    for (const s of ['Alpha', 'Barbell_Deadlift', 'drawing-only']) { await writeFile(path.join(lib, 'out', `${s}-start.png`), png); await writeFile(path.join(lib, 'out', `${s}-end.png`), png2); }
    await writeFile(path.join(lib, 'exercises.json'), JSON.stringify(['Alpha', 'Barbell_Deadlift', 'Standing_Hip', 'Wave2_Ex', 'Reuse_W2'].map((slug) => ({ slug, name: slug }))));
    await writeFile(path.join(lib, 'coach-made.json'), JSON.stringify([{ name: 'Mine' }]));
    await writeFile(path.join(lib, 'wave-3-list.csv'), 'slug,name,batch,pictures,thin_source\nAlpha,Alpha,1,start+end,\nStanding_Hip,Standing_Hip,1,reuse,\nReuse_W2,Reuse_W2,1,reuse,\n');
    await writeFile(path.join(lib, 'status.csv'), 'batch,slug,name,picture,result,redos,reason\n1,Standing_Hip,x,reuse,reuse of drawing-only,0,\n1,Reuse_W2,x,reuse,reuse of Wave2_Ex,0,\n');
    const extra = path.join(await mkdtemp(path.join(os.tmpdir(), 'w3-extra-')), 'extra.csv');
    await writeFile(extra, 'slug,name,batch,pictures,thin_source\nBarbell_Deadlift,Barbell_Deadlift,1,start+end,\n');
    const w1 = await mkdtemp(path.join(os.tmpdir(), 'w3-w1-'));
    await writeFile(path.join(w1, 'wave.json'), JSON.stringify([]));
    const w2 = await mkdtemp(path.join(os.tmpdir(), 'w3-w2-'));
    await writeFile(path.join(w2, 'wave.json'), JSON.stringify([{ external_id: 'Wave2_Ex', paths: ['caltracker/red/w2/v1/0.webp', 'caltracker/red/w2/v1/1.webp'] }]));
    return { lib, w1, w2, extra, dest: path.join(await mkdtemp(path.join(os.tmpdir(), 'w3-dest-')), 'out') };
  }

  it('releases exactly the named held-back exercises and keeps Close-Grip on hold', () => {
    expect(WAVE_3_RELEASED).toHaveLength(6);
    expect(WAVE_3_RELEASED).toContain('Rope_Jumping');
    expect(HELD_BACK).toContain('Close-Grip_Barbell_Bench_Press');
    expect(WAVE_3_RELEASED).not.toContain('Close-Grip_Barbell_Bench_Press');
    const names = new Map([['Barbell_Deadlift', 'Barbell Deadlift'], ['Close-Grip_Barbell_Bench_Press', 'CG']]);
    expect(() => checkExcluded({ ids: ['Barbell_Deadlift'], names, coachNames: [], wave1: new Set() })).toThrow(/held back/);
    expect(() => checkExcluded({ ids: ['Barbell_Deadlift'], names, coachNames: [], wave1: new Set(), released: WAVE_3_RELEASED })).not.toThrow();
    expect(() => checkExcluded({ ids: ['Close-Grip_Barbell_Bench_Press'], names, coachNames: [], wave1: new Set(), released: WAVE_3_RELEASED })).toThrow(/held back/);
  });

  it('adds the extra rows, reuses a wave-2 source, builds a drawing that is not an exercise, and checks the exercise count', async () => {
    const { lib, w1, w2, extra, dest } = await fixture3();
    const opts = { library: lib, dest, wave1Dir: w1, priorDirs: [w2], listFile: 'wave-3-list.csv', waveNumber: 3, extraListFile: extra, released: ['Barbell_Deadlift'], expectExercises: 4 };
    const r = await buildWave2(opts);
    expect(r.wave.map((x) => x.external_id)).toEqual(['Alpha', 'Standing_Hip', 'Reuse_W2', 'Barbell_Deadlift']);
    expect(r.files).toBe(12); // Alpha, Standing_Hip (own, from drawing-only) and Barbell_Deadlift: 3 x (2 pictures + 2 previews)
    const w = JSON.parse(await readFile(path.join(dest, 'wave.json'), 'utf8')) as { external_id: string; paths: string[] }[];
    expect(w[2]!.paths).toEqual(['caltracker/red/w2/v1/0.webp', 'caltracker/red/w2/v1/1.webp']);
    expect(w[1]!.paths[0]).toMatch(/^caltracker\/red\/standing-hip\//);
    expect(parseManifest(await readFile(path.join(dest, 'manifest.tsv'), 'utf8'))).toHaveLength(12);
    expect((await readFile(path.join(dest, 'wave-3-names.md'), 'utf8'))).toContain('Wave 3');
    await expect(buildWave2({ ...opts, dest: path.join(path.dirname(dest), 'other'), expectExercises: 5 })).rejects.toThrow(/expected 5/);
  });

  it('refuses a released exercise that is not released, and an exercise of wave 2 or wave 1', async () => {
    const { lib, w1, w2, extra, dest } = await fixture3();
    await expect(buildWave2({ library: lib, dest, wave1Dir: w1, priorDirs: [w2], listFile: 'wave-3-list.csv', extraListFile: extra })).rejects.toThrow(/held back/);
    await writeFile(path.join(lib, 'wave-3-list.csv'), 'slug,name,batch,pictures,thin_source\nWave2_Ex,Wave2_Ex,1,start+end,\n');
    await writeFile(path.join(lib, 'out', 'Wave2_Ex-start.png'), await readFile(path.join(lib, 'out', 'Alpha-start.png')));
    await expect(buildWave2({ library: lib, dest, wave1Dir: w1, priorDirs: [w2], listFile: 'wave-3-list.csv' })).rejects.toThrow(/earlier wave/);
    await expect(buildWave2({ library: lib, dest: w2, wave1Dir: w1, priorDirs: [w2], listFile: 'wave-3-list.csv' })).rejects.toThrow(/earlier wave folder/);
  });

  it('the exercise import keeps wave 3\'s red pictures', () => {
    const red = ['caltracker/red/rope-jumping/bd1ba3f0f5/0.webp'];
    expect(keepRedPictures(red, ['free-exercise-db/Rope_Jumping/0.webp'])).toEqual(red);
    const two = ['caltracker/red/hip-circles-prone/617bd1817b/0.webp', 'caltracker/red/hip-circles-prone/617bd1817b/1.webp'];
    expect(keepRedPictures(two, ['free-exercise-db/x/0.webp'])).toEqual(two);
  });
});

describe('wave 4', () => {
  it('reads all earlier folders, expects 153 exercises and writes to its own folder', () => {
    const s = waveSettings(4, '/ops');
    expect(s.dest).toBe('/ops/upload-red-wave-4');
    expect(s.options).toEqual({
      waveNumber: 4,
      listFile: 'wave-4-list.csv',
      priorDirs: ['/ops/upload-red-wave-2', '/ops/upload-red-wave-3'],
      expectExercises: 153,
      keptOut: WAVE_4_KEPT_OUT,
    });
    expect(waveSettings(3, '/ops').dest).toBe('/ops/upload-red-wave-3');
    expect(() => waveSettings(5, '/ops')).toThrow(/--wave/);
  });

  it('refuses the four new exercises, the two failed drawings and the one still on hold', () => {
    const out = ['torso-rotation-machine', 'caltracker:lateral-raise-machine', 'dragon-flag', 'barbell-single-leg-romanian-deadlift', 'Bench_Sprint', 'Linear_Acceleration_Wall_Drill'];
    for (const id of out) expect(() => checkExcluded({ ids: [id], names: new Map(), coachNames: [], wave1: new Set(), keptOut: WAVE_4_KEPT_OUT })).toThrow(/kept out/);
    expect(() => checkExcluded({ ids: ['Close-Grip_Barbell_Bench_Press'], names: new Map(), coachNames: [], wave1: new Set(), keptOut: WAVE_4_KEPT_OUT })).toThrow(/held back/);
  });
});
