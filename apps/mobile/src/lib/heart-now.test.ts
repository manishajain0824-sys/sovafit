import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { heartNow } from './heart-now';

// The heart on the food page fills (or empties) at the tap and saves behind it, as the hearts on the lists do.
describe('heartNow', () => {
  it('shows the new state before the save has answered', async () => {
    const shown: boolean[] = [];
    let finish!: () => void;
    const write = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const done = heartNow(false, (on) => shown.push(on), write);
    expect(shown).toEqual([true]);
    expect(write).toHaveBeenCalledWith(true);
    finish();
    expect(await done).toBe(true);
    expect(shown).toEqual([true]);
  });
  it('goes back when the save fails, and says it failed', async () => {
    const shown: boolean[] = [];
    expect(await heartNow(true, (on) => shown.push(on), () => Promise.reject(new Error('offline')))).toBe(false);
    expect(shown).toEqual([false, true]);
  });
});

describe('the screens', () => {
  const read = (file: string) => readFileSync(join(__dirname, '../app/(app)/food', file), 'utf8');
  it('the food page uses it for its heart', () => {
    const src = read('detail.tsx');
    expect(src).toContain('await heartNow(fav, setFav,');
    expect(src).not.toContain('setFav(!fav)');
  });
  it('Favorites shows grey rows while the list is not read yet, never a bare heading', () => {
    const src = read('add.tsx');
    expect(src).toMatch(/favs === null \? \(\s*<FoodSkeleton rows=\{3\} testID="add-favorites-loading" \/>/);
  });
  it('Saved > Foods words its empty heading by the chip', () => {
    expect(read('add.tsx')).toContain('savedFoodsEmptyTitle(savedQuery, foodTag)');
  });
});
