// Reading one label photo: the right languages, and the camera's temporary copy is always deleted afterwards.
import { describe, expect, it, vi } from 'vitest';
import type { LabelPass } from '@caltracker/shared';
import { labelLanguages, readLabelPhoto } from './label-photo';

vi.mock('./label-reader-native', () => ({ labelReader: { available: false, languages: () => [], read: () => Promise.reject(new Error('label_reader_missing')) } }));
vi.mock('expo-file-system', () => ({ File: class {} }));

const URI = 'file:///cache/Camera/label.jpg';
const PASSES = [{ lines: [] }] as unknown as LabelPass[];

describe('labelLanguages (the languages each tested country was read with)', () => {
  it.each([
    ['IN', ['en-US', 'hi-IN']],
    ['BR', ['pt-BR', 'en-US']],
    ['TR', ['tr-TR', 'en-US']],
    ['US', ['en-US']],
    [null, ['en-US']],
  ])('%s', (region, want) => expect(labelLanguages(region)).toEqual(want));
});

describe('readLabelPhoto', () => {
  it('reads the photo with the region’s languages, then deletes it', async () => {
    const read = vi.fn(() => Promise.resolve(PASSES));
    const drop = vi.fn();
    await expect(readLabelPhoto(URI, 'BR', { read, drop })).resolves.toBe(PASSES);
    expect(read).toHaveBeenCalledWith(URI, ['pt-BR', 'en-US']);
    expect(drop.mock.calls).toEqual([[URI]]);
  });

  it('deletes the photo when reading fails, and passes the problem on', async () => {
    const drop = vi.fn();
    await expect(readLabelPhoto(URI, null, { read: () => Promise.reject(new Error('label_read_failed')), drop })).rejects.toThrow('label_read_failed');
    expect(drop.mock.calls).toEqual([[URI]]);
  });

  it('a photo that cannot be deleted never hides the reading', async () => {
    const drop = vi.fn(() => {
      throw new Error('gone');
    });
    await expect(readLabelPhoto(URI, 'IN', { read: () => Promise.resolve(PASSES), drop })).resolves.toBe(PASSES);
  });
});
