import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.fn<() => Promise<boolean>>();
const mem = vi.fn<() => Promise<boolean>>();
vi.mock('expo-image', () => ({ Image: { clearDiskCache: () => disk(), clearMemoryCache: () => mem() } }));

import { clearPhotoCaches, clearPhotoCachesChecked } from './clear-photo-cache';

describe('clearPhotoCaches', () => {
  beforeEach(() => {
    disk.mockReset();
    mem.mockReset();
  });
  it('clears both disk and memory caches', async () => {
    disk.mockResolvedValue(true);
    mem.mockResolvedValue(true);
    await clearPhotoCaches();
    expect(disk).toHaveBeenCalledOnce();
    expect(mem).toHaveBeenCalledOnce();
  });
  it('never throws when clearing fails', async () => {
    disk.mockRejectedValue(new Error('boom'));
    mem.mockImplementation(() => {
      throw new Error('sync boom');
    });
    await expect(clearPhotoCaches()).resolves.toBeUndefined();
  });
  it('checked: true when both caches were emptied', async () => {
    disk.mockResolvedValue(true);
    mem.mockResolvedValue(true);
    await expect(clearPhotoCachesChecked()).resolves.toBe(true);
  });
  it('checked: false when a clear fails or reports false, and never throws', async () => {
    disk.mockRejectedValue(new Error('boom'));
    mem.mockResolvedValue(true);
    await expect(clearPhotoCachesChecked()).resolves.toBe(false);
    disk.mockResolvedValue(false);
    await expect(clearPhotoCachesChecked()).resolves.toBe(false);
  });
});
