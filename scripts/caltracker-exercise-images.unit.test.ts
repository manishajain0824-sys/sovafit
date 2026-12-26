import { readFile } from 'node:fs/promises';
import { thumbPathOf } from '@caltracker/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { loadExtras } from './caltracker-extras';
import {
  folderFor,
  loadOwnImages,
  matchDrawings,
  ownImageFiles,
  ownImageObjectPaths,
  validateOwnImages,
} from './caltracker-exercise-images';

const good = { licence: 'Owned', exercises: { 'caltracker:burpee': { name: 'Burpee', folder: 'burpee' } } };

describe('validateOwnImages', () => {
  it('accepts a good table', () => {
    expect(validateOwnImages(good).exercises['caltracker:burpee']?.folder).toBe('burpee');
  });

  it('rejects a missing licence, a bad folder and a folder used twice', () => {
    expect(() => validateOwnImages({ ...good, licence: '' })).toThrow(/licence/);
    expect(() => validateOwnImages({ ...good, exercises: { a: { name: 'A', folder: '../x' } } })).toThrow(/bad folder/);
    expect(() =>
      validateOwnImages({ ...good, exercises: { a: { name: 'A', folder: 'x' }, b: { name: 'B', folder: 'x' } } }),
    ).toThrow(/used twice/);
  });
});

describe('ownImageObjectPaths', () => {
  it('puts the start and end picture under caltracker/<folder>/, each with a thumbnail file', () => {
    const paths = ownImageObjectPaths({ name: 'Burpee', folder: 'burpee' });
    expect(paths).toEqual(['caltracker/burpee/0.webp', 'caltracker/burpee/1.webp']);
    expect(ownImageFiles(paths[0]!, '/d')).toEqual([
      ['caltracker/burpee/0.webp', '/d/burpee/0.webp'],
      ['caltracker/burpee/0-thumb.webp', '/d/burpee/0-thumb.webp'],
    ]);
  });
});

describe('caltracker-exercise-images.json', () => {
  it('names real exercises, with matching folders', async () => {
    const table = await loadOwnImages();
    const extras = await loadExtras([]);
    for (const [id, entry] of Object.entries(table.exercises)) {
      expect(entry.folder).toBe(folderFor(entry.name));
      if (id.startsWith('caltracker:')) expect(extras.find((e) => e.id === id)?.name).toBe(entry.name);
    }
  });

  // Opens every committed picture, so it grows with the library: 4.1 s on a busy GitHub runner, of vitest's 5 s limit.
  it('has every committed picture as a WebP of at most 1600 px with a 320 px thumbnail', { timeout: 20_000 }, async () => {
    const table = await loadOwnImages();
    for (const entry of Object.values(table.exercises)) {
      for (const objectPath of ownImageObjectPaths(entry)) {
        const [[, full], [thumbPath, thumb]] = ownImageFiles(objectPath) as [[string, string], [string, string]];
        expect(thumbPath).toBe(thumbPathOf(objectPath));
        const f = await sharp(await readFile(full)).metadata();
        const t = await sharp(await readFile(thumb)).metadata();
        expect(f.format).toBe('webp');
        expect(t.format).toBe('webp');
        expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(1600);
        expect(Math.max(t.width, t.height)).toBe(320);
      }
    }
  });
});

describe('matchDrawings', () => {
  const burpee = { name: 'Burpee', folder: 'burpee' };
  const halo = { name: 'Kettlebell Halo', folder: 'kettlebell-halo' };
  const files = ['01A Burpee.png', '01B Burpee.png', 'notes.txt', '03A Something Else.png'];

  it('needs the start and end drawing of every exercise by default', () => {
    expect(matchDrawings([burpee], files)).toEqual([{ entry: burpee, start: '01A Burpee.png', end: '01B Burpee.png' }]);
    expect(() => matchDrawings([burpee, halo], files)).toThrow(/Expected one "NNA Kettlebell Halo.png", found 0/);
  });

  it('in batch mode skips exercises with no drawings in the folder, so the committed pictures stay as they are', () => {
    expect(matchDrawings([burpee, halo], files, { batch: true })).toEqual([
      { entry: burpee, start: '01A Burpee.png', end: '01B Burpee.png' },
    ]);
  });

  it('in batch mode still refuses half a pair, duplicates and an empty batch', () => {
    expect(() => matchDrawings([burpee], ['01A Burpee.png'], { batch: true })).toThrow(/"NNB Burpee.png", found 0/);
    expect(() => matchDrawings([burpee], [...files, '07A Burpee.png'], { batch: true })).toThrow(/"NNA Burpee.png", found 2/);
    expect(() => matchDrawings([burpee], ['notes.txt'], { batch: true })).toThrow(/No drawings/);
  });

  it('only matches the exact name after a two-digit number', () => {
    expect(() => matchDrawings([burpee], ['1A Burpee.png', '01B Burpee.png', 'xxA Burpee.png'], { batch: true })).toThrow(/"NNA Burpee.png", found 0/);
  });
});
