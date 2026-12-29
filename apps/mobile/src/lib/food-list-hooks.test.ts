import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HiddenItem } from '@caltracker/shared';

// The hooks called as functions, twice when a second look at the state is needed: state lives in `cells`.
let cells: unknown[] = [];
let at = 0;
vi.mock('react', () => ({
  useState: (v: unknown) => {
    const i = at++;
    if (!(i in cells)) cells[i] = v;
    return [cells[i], (n: unknown) => (cells[i] = typeof n === 'function' ? (n as (p: unknown) => unknown)(cells[i]) : n)];
  },
  useMemo: (f: () => unknown) => {
    const i = at++;
    if (!(i in cells)) cells[i] = f();
    return cells[i];
  },
  useRef: (v: unknown) => {
    const i = at++;
    if (!(i in cells)) cells[i] = { current: v };
    return cells[i];
  },
  useCallback: (f: unknown) => f,
}));
class FoodCallError extends Error {
  constructor(public code: string | null, public offline = false, public noSignal = offline) {
    super('x');
  }
}
const api = { hideFoodItem: vi.fn(), unhideFoodItem: vi.fn(), readHiddenQuietly: vi.fn(), saveFavourite: vi.fn(), removeFavourite: vi.fn(), fetchFavouriteFoods: vi.fn(), FoodCallError };
vi.mock('./food-items-api', () => api);
const { readHearts, useFoodHearts } = await import('./use-food-hearts');
const { useRemovedRows } = await import('./use-removed-rows');

const render = <T>(hook: () => T): T => ((at = 0), hook());
const tick = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => {
  cells = [];
  Object.values(api).forEach((f) => 'mockReset' in f && f.mockReset());
  api.readHiddenQuietly.mockResolvedValue([]);
});

describe('hearts', () => {
  const amount = { servingLabel: 'g', quantity: 150 };
  it('fills at once, saves the food at that amount, then reads the list', async () => {
    const onError = vi.fn();
    const useIt = () => useFoodHearts('me', onError);
    api.saveFavourite.mockResolvedValue(undefined);
    api.fetchFavouriteFoods.mockResolvedValue([{ dbFoodId: 'rice' }]);
    const done = render(useIt).toggle('rice', 'v1', amount);
    expect(render(useIt).isFav('rice')).toBe(true);
    await done;
    expect(api.saveFavourite).toHaveBeenCalledWith('me', 'v1', 'g', 150);
    expect(render(useIt).favs).toEqual([{ dbFoodId: 'rice' }]);
    expect(onError).toHaveBeenLastCalledWith(null);
  });

  it('goes back when it could not be saved, and says so', async () => {
    const onError = vi.fn();
    const useIt = () => useFoodHearts('me', onError);
    render(useIt).setRead([{ dbFoodId: 'rice' }] as never);
    api.removeFavourite.mockRejectedValue(new FoodCallError(null, true));
    const done = render(useIt).toggle('rice', 'v1', amount);
    expect(render(useIt).isFav('rice')).toBe(false);
    await done;
    expect(render(useIt).isFav('rice')).toBe(true);
    expect(onError).toHaveBeenLastCalledWith(expect.any(String));
  });
});

describe('removed rows', () => {
  const hidden = (h: { items: readonly HiddenItem[] }) => h.items.map((i) => i.key);
  it('leaves at once, Undo brings it back', async () => {
    const failed = vi.fn();
    const useIt = () => useRemovedRows('me', failed);
    api.hideFoodItem.mockResolvedValue(undefined);
    api.unhideFoodItem.mockResolvedValue(undefined);
    const item = render(useIt).remove('saved_food', 'coach-oats', '2026-12-01T00:00:00Z')!;
    expect(hidden(render(useIt))).toEqual(['coach-oats']);
    await tick();
    expect(api.hideFoodItem).toHaveBeenCalledWith('me', expect.objectContaining({ kind: 'saved_food', key: 'coach-oats' }));
    render(useIt).putBack(item);
    expect(hidden(render(useIt))).toEqual([]);
    await tick();
    expect(failed).not.toHaveBeenCalled();
  });

  it('a save that failed brings the row back and says which one', async () => {
    const failed = vi.fn();
    const useIt = () => useRemovedRows('me', failed);
    api.hideFoodItem.mockRejectedValue(new FoodCallError(null, true));
    render(useIt).remove('recent_food', 'rice', null);
    await tick();
    await tick();
    expect(hidden(render(useIt))).toEqual([]);
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ kind: 'recent_food', key: 'rice' }), expect.any(String));
  });
});

describe('the other page reads only after what this one is still saving', () => {
  // Two pages: each has its own state, both share the open writes.
  const page = () => {
    let mine: unknown[] = [];
    return <T>(hook: () => T): T => {
      cells = mine;
      const out = render(hook);
      mine = cells;
      return out;
    };
  };
  const later = () => {
    let ok!: () => void;
    const promise = new Promise<void>((r) => (ok = r));
    return { promise, ok };
  };

  it('a heart being saved: the Favorites read waits for it', async () => {
    const save = later();
    api.saveFavourite.mockReturnValue(save.promise);
    api.fetchFavouriteFoods.mockResolvedValue([]);
    const useIt = () => useFoodHearts('me', vi.fn());
    const done = render(useIt).toggle('rice', 'v1', { servingLabel: 'g', quantity: 150 });
    const read = readHearts('me');
    await tick();
    expect(api.fetchFavouriteFoods).not.toHaveBeenCalled();
    save.ok();
    await Promise.all([done, read]);
    expect(api.fetchFavouriteFoods).toHaveBeenCalled();
  });

  it('Remove, then a quick Undo: the read waits for both, though the Undo has not started', async () => {
    const [hide, show] = [later(), later()];
    api.hideFoodItem.mockReturnValue(hide.promise);
    api.unhideFoodItem.mockReturnValue(show.promise);
    const useIt = () => useRemovedRows('me', vi.fn());
    const [search, main] = [page(), page()];
    const item = search(useIt).remove('saved_food', 'rice', null)!;
    search(useIt).putBack(item);
    const load = main(useIt).marks!.load();
    await tick();
    expect(api.readHiddenQuietly).not.toHaveBeenCalled();
    hide.ok();
    await tick();
    expect(api.unhideFoodItem).toHaveBeenCalled();
    expect(api.readHiddenQuietly).not.toHaveBeenCalled();
    show.ok();
    await load;
    expect(api.readHiddenQuietly).toHaveBeenCalledTimes(1);
  });
});
