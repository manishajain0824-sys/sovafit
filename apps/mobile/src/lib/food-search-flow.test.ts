import { describe, expect, it, vi } from 'vitest';
import type { FoodHit, LoggableFood, RefFood } from '@caltracker/shared';
import { inlineFoodRows, LOCAL_GIVE_UP_MS, searchFailureLine, usdaState as stateOf, initialQuery, mergeSearchResults, heldSearch, keptHits, searchStepsShown, SEARCH_STEPS_AFTER_MS, type MergedFood, keepSameRegions, myFoodQuickAdd, quickAddDay, recentQuickAdd, favoriteMeta, undoQuickAdd, undoQuickAddSafely, undoFoodsSafely, regionsKey, runLocalFirstSearch, usdaState, isRetryableSearchError, withPacketServing, withPacketsRead } from './food-search-flow';

const ref = (name: string): RefFood =>
  ({ versionId: name, source: 'ref', attribution: null, foodId: null, snapshot: { name } as never, regions: ['IN'], sourceId: 'sov-in:x', score: 1 });
const hit = (name: string): FoodHit => ({ fdcId: '1', name, brand: null, kcal: 1, protein: 1, carbs: 1, fat: 1 });
const never = <T,>() => new Promise<T>(() => undefined);

function harness() {
  const log: string[] = [];
  let alive = true;
  return {
    log,
    kill: () => (alive = false),
    cb: {
      onLocal: (f: RefFood[], answered: boolean) => log.push(answered ? `local:${f.map((x) => x.snapshot.name).join(',')}` : 'local-out'),
      onUsda: (h: FoodHit[]) => log.push(`usda:${h.length}`),
      onUsdaError: () => log.push('usda-error'),
      alive: () => alive,
    },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('runLocalFirstSearch', () => {
  it('shows local results while USDA is still pending (never blocks on USDA)', async () => {
    const h = harness();
    void runLocalFirstSearch('dal', { ref: () => Promise.resolve([ref('Dal tadka')]), usda: () => never<FoodHit[]>() }, h.cb);
    await tick();
    expect(h.log).toEqual(['local:Dal tadka']);
  });
  it('appends USDA after local when it arrives', async () => {
    const h = harness();
    let release: (v: FoodHit[]) => void = () => undefined;
    const p = runLocalFirstSearch('dal', { ref: () => Promise.resolve([ref('Dal tadka')]), usda: () => new Promise((r) => (release = r)) }, h.cb);
    await tick();
    release([hit('Lentils')]);
    await p;
    expect(h.log).toEqual(['local:Dal tadka', 'usda:1']);
  });
  it('USDA that answers first waits for the regional foods, so its rows are added below and nothing moves', async () => {
    const h = harness();
    let releaseLocal: (v: RefFood[]) => void = () => undefined;
    const p = runLocalFirstSearch('dal', { ref: () => new Promise((r) => (releaseLocal = r)), usda: () => Promise.resolve([hit('Lentils')]) }, h.cb);
    await tick();
    expect(h.log).toEqual([]);
    releaseLocal([ref('Dal tadka')]);
    await p;
    expect(h.log).toEqual(['local:Dal tadka', 'usda:1']);
  });
  it('a USDA failure that comes first is also told after the regional foods', async () => {
    const h = harness();
    let releaseLocal: (v: RefFood[]) => void = () => undefined;
    const p = runLocalFirstSearch('dal', { ref: () => new Promise((r) => (releaseLocal = r)), usda: () => Promise.reject(new Error('busy')) }, h.cb);
    await tick();
    expect(h.log).toEqual([]);
    releaseLocal([ref('Dal tadka')]);
    await p;
    expect(h.log).toEqual(['local:Dal tadka', 'usda-error']);
  });
  it('Sovafit search that hangs: USDA rows wait 8 s at most, then show; the late Sovafit answer is dropped so no row moves', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      let releaseLocal: (v: RefFood[]) => void = () => undefined;
      const p = runLocalFirstSearch('dal', { ref: () => new Promise((r) => (releaseLocal = r)), usda: () => Promise.resolve([hit('Lentils')]) }, h.cb);
      await vi.advanceTimersByTimeAsync(LOCAL_GIVE_UP_MS - 1);
      expect(h.log).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(h.log).toEqual(['local-out', 'usda:1']);
      releaseLocal([ref('Dal tadka')]);
      await p;
      expect(h.log).toEqual(['local-out', 'usda:1']);
      expect(LOCAL_GIVE_UP_MS).toBe(8000);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Sovafit search that answers in time leaves no timer behind', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      await runLocalFirstSearch('dal', { ref: () => Promise.resolve([ref('Dal tadka')]), usda: () => Promise.resolve([]) }, h.cb);
      expect(vi.getTimerCount()).toBe(0);
      expect(h.log).toEqual(['local:Dal tadka', 'usda:0']);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a failed regional search still shows USDA, and a failed USDA keeps local', async () => {
    const a = harness();
    await runLocalFirstSearch('x', { ref: () => Promise.reject(new Error('no')), usda: () => Promise.resolve([hit('A')]) }, a.cb);
    expect(a.log).toEqual(['local-out', 'usda:1']);
    const b = harness();
    await runLocalFirstSearch('x', { ref: () => Promise.resolve([ref('R')]), usda: () => Promise.reject(new Error('busy')) }, b.cb);
    expect(b.log).toEqual(['local:R', 'usda-error']);
  });
  it('reports nothing once the search is replaced', async () => {
    const h = harness();
    h.kill();
    await runLocalFirstSearch('x', { ref: () => Promise.resolve([ref('R')]), usda: () => Promise.resolve([hit('A')]) }, h.cb);
    expect(h.log).toEqual([]);
  });
});

const failure = (code: string | null, offline = false) => Object.assign(new Error(code ?? 'x'), { code, offline });

describe('a Sovafit search that did not answer (it failed, or was still out after 8 s)', () => {
  const FAILED = "Couldn't search foods. Please try again.";
  // What the screen shows after the search's events, from the same pure pieces the hook and the two screens use.
  function screen(own: number) {
    const s = { localDone: false, localFailed: false, usdaDone: false, usdaError: false, usda: 0 };
    const cb = {
      onLocal: (_f: RefFood[], answered: boolean) => {
        s.localDone = true;
        s.localFailed = !answered;
      },
      onUsda: (h: FoodHit[]) => {
        s.usdaDone = true;
        s.usda = h.length;
      },
      onUsdaError: () => {
        s.usdaDone = true;
        s.usdaError = true;
      },
      alive: () => true,
    };
    const view = () => ({
      state: stateOf({ localDone: s.localDone, usdaDone: s.usdaDone, usdaError: s.usdaError, localCount: own, usdaCount: s.usda, localFailed: s.localFailed }),
      steps: searchStepsShown({ waited: true, ownReady: true, localDone: s.localDone, localFailed: s.localFailed, usdaPending: !s.usdaDone }),
      line: searchFailureLine({ localFailed: s.localFailed, rowsShown: own + s.usda > 0, usdaError: null }),
    });
    return { cb, view };
  }
  const failing = () => Promise.reject<RefFood[]>(new Error('no'));

  it.each([0, 2])('failed, USDA found nothing (own foods on screen: %i): "Couldn’t search foods", never "no matches" or a tick', async (own) => {
    const sc = screen(own);
    await runLocalFirstSearch('dal', { ref: failing, usda: () => Promise.resolve([]) }, sc.cb);
    expect(sc.view()).toEqual({ state: 'error', steps: false, line: FAILED });
  });

  it('failed, USDA still out: keeps searching, and no steps (Sovafit foods would be ticked)', async () => {
    const sc = screen(1);
    void runLocalFirstSearch('dal', { ref: failing, usda: () => never<FoodHit[]>() }, sc.cb);
    await tick();
    expect(sc.view()).toMatchObject({ state: 'searching', steps: false });
  });

  it.each([0, 2])('timed out, USDA found nothing (own foods on screen: %i): "Couldn’t search foods"', async (own) => {
    vi.useFakeTimers();
    try {
      const sc = screen(own);
      void runLocalFirstSearch('dal', { ref: () => never<RefFood[]>(), usda: () => Promise.resolve([]) }, sc.cb);
      await vi.advanceTimersByTimeAsync(LOCAL_GIVE_UP_MS - 1);
      expect(sc.view().state).toBe('searching');
      await vi.advanceTimersByTimeAsync(1);
      expect(sc.view()).toEqual({ state: 'error', steps: false, line: FAILED });
    } finally {
      vi.useRealTimers();
    }
  });

  it('timed out, USDA still out: keeps searching, and no steps', async () => {
    vi.useFakeTimers();
    try {
      const sc = screen(0);
      void runLocalFirstSearch('dal', { ref: () => never<RefFood[]>(), usda: () => never<FoodHit[]>() }, sc.cb);
      await vi.advanceTimersByTimeAsync(LOCAL_GIVE_UP_MS);
      expect(sc.view()).toMatchObject({ state: 'searching', steps: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('USDA found foods: they show, with no line', async () => {
    const sc = screen(0);
    await runLocalFirstSearch('dal', { ref: failing, usda: () => Promise.resolve([hit('Lentils')]) }, sc.cb);
    expect(sc.view()).toMatchObject({ state: 'results', steps: false });
  });

  it('an answer with no foods is still an answer: "no matches" and the steps stay as they were', async () => {
    const sc = screen(0);
    await runLocalFirstSearch('dal', { ref: () => Promise.resolve([]), usda: () => Promise.resolve([]) }, sc.cb);
    expect(sc.view()).toMatchObject({ state: 'empty' });
    const out = screen(0);
    void runLocalFirstSearch('dal', { ref: () => Promise.resolve([]), usda: () => never<FoodHit[]>() }, out.cb);
    await tick();
    expect(out.view()).toMatchObject({ state: 'searching', steps: true });
  });

  it('the line: never "USDA foods didn’t answer." when Sovafit did not answer', () => {
    expect(searchFailureLine({ localFailed: true, rowsShown: true, usdaError: 'The food database is slow. Try again.' })).toBe(FAILED);
    expect(searchFailureLine({ localFailed: true, rowsShown: true, usdaError: null })).toBe(FAILED);
    expect(searchFailureLine({ localFailed: true, rowsShown: false, usdaError: null })).toBe(FAILED);
    // Nothing on screen and USDA said why: its own words, as before.
    expect(searchFailureLine({ localFailed: true, rowsShown: false, usdaError: 'Lots of people searching. Try again in a minute.' })).toBe('Lots of people searching. Try again in a minute.');
  });

  it('the line when only USDA failed is as before', () => {
    expect(searchFailureLine({ localFailed: false, rowsShown: true, usdaError: 'The food database is slow. Try again.' })).toBe('USDA foods didn’t answer.');
    expect(searchFailureLine({ localFailed: false, rowsShown: false, usdaError: 'The food database is slow. Try again.' })).toBe('The food database is slow. Try again.');
    expect(searchFailureLine({ localFailed: false, rowsShown: false, usdaError: null })).toBe("Couldn't search foods.");
  });
});

describe('isRetryableSearchError', () => {
  it('retries a lost signal and a 502/504 only', () => {
    expect(isRetryableSearchError(failure(null, true))).toBe(true);
    expect(isRetryableSearchError(failure('upstream_unavailable'))).toBe(true);
    expect(isRetryableSearchError(failure('cache_failed'))).toBe(true);
    expect(isRetryableSearchError(failure('502'))).toBe(true);
    expect(isRetryableSearchError(failure('504'))).toBe(true);
  });
  it('never retries busy, not configured, sign-in, bad request or unknown errors', () => {
    for (const c of ['food_search_busy', '429', 'not_configured', '503', '401', 'unauthorized', '400', 'invalid_request', null]) expect(isRetryableSearchError(failure(c))).toBe(false);
    expect(isRetryableSearchError(new Error('boom'))).toBe(false);
    expect(isRetryableSearchError('x')).toBe(false);
  });
});

describe('runLocalFirstSearch silent retry', () => {
  it('tries USDA once more after a 502 and shows the rows, no error', async () => {
    const h = harness();
    const usda = vi.fn().mockRejectedValueOnce(failure('upstream_unavailable')).mockResolvedValueOnce([hit('Isopure')]);
    await runLocalFirstSearch('isopure', { ref: () => Promise.resolve([]), usda }, h.cb, 0);
    expect(usda).toHaveBeenCalledTimes(2);
    expect(h.log).toEqual(['local:', 'usda:1']);
  });
  it('shows the error after the one retry also fails (two calls, never more)', async () => {
    const h = harness();
    const usda = vi.fn().mockRejectedValue(failure(null, true));
    await runLocalFirstSearch('x', { ref: () => Promise.resolve([]), usda }, h.cb, 0);
    expect(usda).toHaveBeenCalledTimes(2);
    expect(h.log).toEqual(['local:', 'usda-error']);
  });
  it('does not retry a busy or not-configured answer', async () => {
    for (const c of ['food_search_busy', 'not_configured', '401']) {
      const h = harness();
      const usda = vi.fn().mockRejectedValue(failure(c));
      await runLocalFirstSearch('x', { ref: () => Promise.resolve([]), usda }, h.cb, 0);
      expect(usda).toHaveBeenCalledTimes(1);
      expect(h.log).toEqual(['local:', 'usda-error']);
    }
  });
  it('does not retry once the search was replaced', async () => {
    const h = harness();
    const usda = vi.fn().mockImplementation(() => {
      h.kill();
      return Promise.reject(failure('502'));
    });
    await runLocalFirstSearch('x', { ref: () => Promise.resolve([]), usda }, h.cb, 0);
    expect(usda).toHaveBeenCalledTimes(1);
  });
});

describe('usdaState', () => {
  const base = { localDone: true, usdaDone: false, usdaError: false, localCount: 0, usdaCount: 0 };
  it('says searching until USDA answers, whatever local found', () => {
    expect(usdaState({ ...base, localCount: 3 })).toBe('searching');
  });
  it('error, results, empty, none', () => {
    expect(usdaState({ ...base, usdaError: true })).toBe('error');
    expect(usdaState({ ...base, usdaDone: true, usdaCount: 2 })).toBe('results');
    expect(usdaState({ ...base, usdaDone: true })).toBe('empty');
    expect(usdaState({ ...base, usdaDone: true, localCount: 1 })).toBe('none');
  });
});

describe('regions identity (refocus must not re-search)', () => {
  it('same codes in a new array keep the old array and key', () => {
    const a = ['IN', 'BR'];
    expect(keepSameRegions(a, ['IN', 'BR'])).toBe(a);
    expect(regionsKey(['IN', 'BR'])).toBe(regionsKey(a));
  });
  it('a real change, or null/undefined, is told apart', () => {
    const a = ['IN'];
    expect(keepSameRegions(a, ['BR'])).toEqual(['BR']);
    expect(regionsKey(undefined)).not.toBe(regionsKey(null));
    expect(keepSameRegions(null, null)).toBeNull();
  });
});

describe('usdaState with recents and my foods counted as local', () => {
  it('hides the USDA section when nothing came and local rows exist', () => {
    expect(usdaState({ localDone: true, usdaDone: true, usdaError: false, localCount: 2, usdaCount: 0 })).toBe('none');
  });
});

describe('initialQuery', () => {
  it('reads the q param, trimmed; nothing when missing', () => {
    expect(initialQuery(' banana ')).toBe('banana');
    expect(initialQuery(['egg', 'x'])).toBe('egg');
    expect(initialQuery(undefined)).toBe('');
  });
});

describe('quickAddDay', () => {
  const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  it('param, then the chosen day, then today; never the future', () => {
    expect(quickAddDay('2026-12-10', '2026-12-09', '2026-12-13', isDay)).toBe('2026-12-10');
    expect(quickAddDay(undefined, '2026-12-09', '2026-12-13', isDay)).toBe('2026-12-09');
    expect(quickAddDay('junk', undefined, '2026-12-13', isDay)).toBe('2026-12-13');
    expect(quickAddDay('2026-12-20', undefined, '2026-12-13', isDay)).toBe('2026-12-13');
  });
});

describe('recentQuickAdd', () => {
  const food = (last?: { servingLabel: string; quantity: number }): LoggableFood =>
    ({ versionId: 'v1', source: 'usda', attribution: null, foodId: 'f', snapshot: { name: 'Banana', brand: null, source: 'usda', per100g: {} as never, servings: [{ label: '1 medium', grams: 118 }] }, ...(last ? { last } : {}) });
  it('uses the last serving and amount, with the key', () => {
    expect(recentQuickAdd(food({ servingLabel: '1 medium', quantity: 2 }), 'k1')).toEqual({ versionId: 'v1', servingLabel: '1 medium', quantity: 2, key: 'k1' });
  });
  it('no known last amount, or a serving that no longer exists: no quick add', () => {
    expect(recentQuickAdd(food(), 'k')).toBeNull();
    expect(recentQuickAdd(food({ servingLabel: 'gone', quantity: 1 }), 'k')).toBeNull();
  });
});

describe('myFoodQuickAdd', () => {
  const mine = (servings: { label: string; grams: number }[]): LoggableFood =>
    ({ versionId: 'v-mine', source: 'custom', attribution: null, foodId: 'f-mine', snapshot: { name: 'Dal', brand: null, source: 'custom', per100g: {} as never, servings } });
  const logged = (dbFoodId: string, last: { servingLabel: string; quantity: number }) =>
    ({ ...mine([]), versionId: 'v-old', dbFoodId, last });
  it('never logged: the first serving at its own starting amount, as the detail screen starts', () => {
    expect(myFoodQuickAdd(mine([{ label: '1 bowl', grams: 200 }]), [], 'k')).toEqual({ versionId: 'v-mine', servingLabel: '1 bowl', quantity: 1, key: 'k' });
  });
  it('no servings of its own: 1 × 100 g, as the detail screen starts', () => {
    expect(myFoodQuickAdd(mine([]), [], 'k')).toEqual({ versionId: 'v-mine', servingLabel: '100 g', quantity: 1, key: 'k' });
  });
  it('no usable serving at all: null (no + shown)', () => {
    expect(myFoodQuickAdd({ ...mine([]), snapshot: { ...mine([]).snapshot, servings: [] } }, [], 'k', () => [])).toBeNull();
  });
  it('a Recent row for the same food: its last serving and amount, on My foods version', () => {
    const recent = [logged('f-other', { servingLabel: '1 bowl', quantity: 5 }), logged('f-mine', { servingLabel: '1 bowl', quantity: 2 })];
    expect(myFoodQuickAdd(mine([{ label: '1 bowl', grams: 200 }]), recent, 'k')).toEqual({ versionId: 'v-mine', servingLabel: '1 bowl', quantity: 2, key: 'k' });
  });
  it('a Recent last serving the food no longer has: back to the first serving', () => {
    const recent = [logged('f-mine', { servingLabel: 'gone', quantity: 3 })];
    expect(myFoodQuickAdd(mine([{ label: '1 bowl', grams: 200 }]), recent, 'k')).toEqual({ versionId: 'v-mine', servingLabel: '1 bowl', quantity: 1, key: 'k' });
  });
});

describe('undoQuickAdd', () => {
  it('removes the item that add key made', async () => {
    const remove = vi.fn(() => Promise.resolve());
    const findItemId = vi.fn(() => Promise.resolve('item-9'));
    expect(await undoQuickAdd({ findItemId, remove }, 'meal-1', 'k1')).toBe(true);
    expect(findItemId).toHaveBeenCalledWith('meal-1', 'k1');
    expect(remove).toHaveBeenCalledWith('item-9');
  });
  it('removes nothing when the item is already gone', async () => {
    const remove = vi.fn(() => Promise.resolve());
    expect(await undoQuickAdd({ findItemId: () => Promise.resolve(null), remove }, 'm', 'k')).toBe(false);
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('undoQuickAddSafely (Undo always says what happened)', () => {
  it('is ok when the item was removed', async () => {
    const deps = { tidy: () => Promise.resolve(), findItemId: () => Promise.resolve('i1'), remove: () => Promise.resolve() };
    expect(await undoQuickAddSafely(deps, 'm', 'k', 'Breakfast')).toEqual({ ok: true });
  });
  it('says "Already removed." when the item is not found (it is not in the meal)', async () => {
    const deps = { tidy: () => Promise.resolve(), findItemId: () => Promise.resolve(null), remove: vi.fn(() => Promise.resolve()) };
    expect(await undoQuickAddSafely(deps, 'm', 'k', 'Breakfast')).toEqual({ ok: false, text: 'Already removed.' });
    expect(deps.remove).not.toHaveBeenCalled();
  });
  it('says so when the lookup or the delete fails, instead of throwing', async () => {
    const find = { tidy: () => Promise.resolve(), findItemId: () => Promise.reject(new Error('offline')), remove: () => Promise.resolve() };
    expect(await undoQuickAddSafely(find, 'm', 'k', 'Lunch')).toEqual({ ok: false, text: "Couldn't undo. Remove it from Lunch instead." });
    const del = { tidy: () => Promise.resolve(), findItemId: () => Promise.resolve('i'), remove: () => Promise.reject(new Error('42501')) };
    expect((await undoQuickAddSafely(del, 'm', 'k', 'Lunch')).ok).toBe(false);
  });
});

describe('undoFoodsSafely (Undo after a whole meal was added)', () => {
  it('removes exactly the foods added, by their keys', async () => {
    const remove = vi.fn(() => Promise.resolve());
    const deps = { tidy: () => Promise.resolve(), findItemId: (m: string, k: string) => Promise.resolve(k === 'gone' ? null : `${m}:${k}`), remove };
    expect(await undoFoodsSafely(deps, 'm', ['a', 'gone', 'b'], 'Lunch')).toEqual({ ok: true });
    expect(remove.mock.calls).toEqual([['m:a'], ['m:b']]);
  });
  it('deletes one after another, in order, and goes on after a failure: side by side the meal total can stay too high', async () => {
    const log: string[] = [];
    const deps = {
      tidy: () => Promise.resolve(),
      findItemId: (_: string, k: string) => Promise.resolve(k),
      remove: async (id: string) => {
        log.push(`start ${id}`);
        await new Promise((r) => setTimeout(r, id === 'a' ? 5 : 0));
        log.push(`end ${id}`);
        if (id === 'a') throw new Error('offline');
      },
    };
    expect((await undoFoodsSafely(deps, 'm', ['a', 'b', 'c'], 'Lunch')).ok).toBe(false);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });
  it('tries every food and says when some or all are left', async () => {
    const deps = (bad: string[]) => ({ tidy: () => Promise.resolve(), findItemId: (_: string, k: string) => Promise.resolve(k), remove: (id: string) => (bad.includes(id) ? Promise.reject(new Error('offline')) : Promise.resolve()) });
    expect(await undoFoodsSafely(deps(['a']), 'm', ['a', 'b'], 'Lunch')).toEqual({ ok: false, text: "Couldn't undo everything. Check Lunch and remove what is left." });
    expect(await undoFoodsSafely(deps(['a', 'b']), 'm', ['a', 'b'], 'Lunch')).toEqual({ ok: false, text: "Couldn't undo. Remove the foods from Lunch instead." });
  });
});

describe('Undo leaves no empty meal (MJ, 24 Dec)', () => {
  /** One meal on the server: tidy deletes it only when nothing is left in it, as the real one does. */
  function server(foods: string[]) {
    const s = { foods: [...foods], meal: true, offline: false };
    const net = () => (s.offline ? Promise.reject(new Error('offline')) : Promise.resolve());
    const deps = {
      findItemId: (_: string, k: string) => net().then(() => (s.foods.includes(k) ? k : null)),
      remove: (id: string) => net().then(() => void (s.foods = s.foods.filter((f) => f !== id))),
      tidy: vi.fn(() => {
        if (s.foods.length === 0) s.meal = false;
        return Promise.resolve();
      }),
    };
    return { s, deps };
  }
  it('Undo of the first food takes the meal away', async () => {
    const one = server(['a']);
    expect(await undoQuickAddSafely(one.deps, 'm', 'a', 'Lunch')).toEqual({ ok: true });
    expect(one.s.meal).toBe(false);
    const several = server(['a', 'b']);
    expect(await undoFoodsSafely(several.deps, 'm', ['a', 'b'], 'Lunch')).toEqual({ ok: true });
    expect(several.s.meal).toBe(false);
    expect(several.deps.tidy).toHaveBeenCalledTimes(1);
    expect(several.deps.tidy).toHaveBeenCalledWith('m');
  });
  it('a meal with other foods, from before or added in between, loses only that food', async () => {
    const { s, deps } = server(['before', 'a', 'between']);
    await undoQuickAddSafely(deps, 'm', 'a', 'Lunch');
    expect(s).toMatchObject({ foods: ['before', 'between'], meal: true });
    const many = server(['before', 'a', 'b']);
    await undoFoodsSafely(many.deps, 'm', ['a', 'b'], 'Lunch');
    expect(many.s).toMatchObject({ foods: ['before'], meal: true });
  });
  it('no signal: says so and the food stays; the meal is still checked later, as the delete may have arrived', async () => {
    const { s, deps } = server(['a']);
    s.offline = true;
    expect(await undoQuickAddSafely(deps, 'm', 'a', 'Lunch')).toEqual({ ok: false, text: "Couldn't undo. Remove it from Lunch instead." });
    expect(await undoFoodsSafely(deps, 'm', ['a'], 'Lunch')).toEqual({ ok: false, text: "Couldn't undo. Remove the foods from Lunch instead." });
    expect(s).toMatchObject({ foods: ['a'], meal: true });
    expect(deps.tidy).toHaveBeenCalledTimes(2);
  });
  it('a failed tidy does not turn a done Undo into an error', async () => {
    const { deps } = server(['a']);
    deps.tidy.mockRejectedValue(new Error('storage full'));
    expect(await undoQuickAddSafely(deps, 'm', 'a', 'Lunch')).toEqual({ ok: true });
  });
});

describe('inlineFoodRows (Add a meal: foods inline, no extra tap)', () => {
  const own = (name: string) => ({ versionId: `own-${name}`, snapshot: { name, brand: null } }) as unknown as LoggableFood;
  const branded = (name: string, fdcId: string): FoodHit => ({ ...hit(name), fdcId, brand: 'Acme' });

  it("lists the client's own foods first, then regional, then USDA / branded", () => {
    const rows = inlineFoodRows('monster', [own('Monster zero')], [ref('Monster munch')], [branded('Monster energy', '9')]);
    expect(rows.map((r) => r.kind)).toEqual(['used', 'ref', 'hit']);
  });

  it('shows foods from local data alone, before any external answer', () => {
    expect(inlineFoodRows('banana', [own('Banana')], [], []).map((r) => r.kind)).toEqual(['used']);
  });

  it('does not list a used food a second time as a regional row', () => {
    const rows = inlineFoodRows('dal', [{ ...own('Dal tadka'), versionId: 'x' }], [{ ...ref('Dal tadka'), versionId: 'x' }], []);
    expect(rows.map((r) => r.kind)).toEqual(['used']);
  });

  it('puts generic USDA above branded USDA', () => {
    const rows = inlineFoodRows('banana', [], [], [branded('Banana chips', '2'), { ...hit('Banana'), fdcId: '1' }]);
    expect(rows.map((r) => (r.kind === 'hit' ? r.hit.fdcId : ''))).toEqual(['1', '2']);
  });
});

describe('favoriteMeta', () => {
  const fav = (last?: { servingLabel: string; quantity: number }): LoggableFood =>
    ({ versionId: 'v', source: 'usda', attribution: null, foodId: 'f', snapshot: { name: 'Banana', brand: null, source: 'usda', per100g: { kcal: 100, protein: 1, carbs: 20, fat: 0.5, micros: {} } as never, servings: [{ label: '1 medium', grams: 100 }] }, ...(last ? { last } : {}) });
  it('amount, then the numbers at that amount', () => {
    const m = favoriteMeta(fav({ servingLabel: '1 medium', quantity: 2 }));
    expect(m).toContain('2');
    expect(m).toContain('200 kcal');
  });
  it('no saved amount: nothing to show', () => {
    expect(favoriteMeta(fav())).toBeNull();
    expect(favoriteMeta(fav({ servingLabel: 'gone', quantity: 1 }))).toBeNull();
  });
});

describe('withPacketsRead', () => {
  it('a food read before the packets are back waits for them, so its packet is there when the box opens', async () => {
    const food = { versionId: 'v1', foodId: 'f', snapshot: { name: 'Bar', servings: [] } } as unknown as LoggableFood;
    let arrive: (p: Record<string, { label: string; grams: number }>) => void = () => undefined;
    let got: LoggableFood | null = null;
    const p = withPacketsRead(Promise.resolve(food), 'f', new Promise((r) => (arrive = r))).then((f) => (got = f));
    await tick();
    expect(got).toBeNull();
    arrive({ f: { label: 'Packet (34 g)', grams: 34 } });
    expect((await p).snapshot.servings).toEqual([{ label: 'Packet (34 g)', grams: 34 }]);
  });
});

describe('withPacketServing', () => {
  const food = (): LoggableFood =>
    ({ versionId: 'v1', source: 'usda', attribution: null, foodId: 'f', snapshot: { name: 'Bar', brand: null, source: 'usda', per100g: {} as never, servings: [] }, last: { servingLabel: 'Packet (34 g)', quantity: 2 } });
  it('a Recent saved at the packet gets its "+" once the packet is known', () => {
    expect(recentQuickAdd(food(), 'k')).toBeNull();
    const withIt = withPacketServing(food(), 'f', { f: { label: 'Packet (34 g)', grams: 34 } });
    expect(recentQuickAdd(withIt, 'k')).toEqual({ versionId: 'v1', servingLabel: 'Packet (34 g)', quantity: 2, key: 'k' });
  });
  it('a scanned food (no foodId of its own) gets its packet through its database food id', () => {
    const scanned = { ...food(), foodId: null } as LoggableFood;
    expect(recentQuickAdd(withPacketServing(scanned, 'db-food', { 'db-food': { label: 'Packet (34 g)', grams: 34 } }), 'k')).not.toBeNull();
    expect(withPacketServing(scanned, '', { 'db-food': { label: 'Packet (34 g)', grams: 34 } })).toBe(scanned);
  });
  it('leaves the food alone with no packet or when it is already listed', () => {
    const f = food();
    expect(withPacketServing(f, 'f', {})).toBe(f);
    const listed = withPacketServing(f, 'f', { f: { label: 'Packet (34 g)', grams: 34 } });
    expect(withPacketServing(listed, 'f', { f: { label: 'packet (34 g)', grams: 34 } })).toBe(listed);
  });
});

describe('mergeSearchResults (search steps, MJ 24 Dec): USDA rows always sit below the foods already found', () => {
  const names = (rows: MergedFood[]) => rows.map((x) => x.ref?.snapshot.name ?? `usda:${x.hit?.name}`);
  const local = (name: string, id: string): RefFood => ({ ...ref(name), sourceId: `sov-in:${id}` });
  const usda = (name: string, id: string): FoodHit => ({ ...hit(name), fdcId: id });
  it('every Sovafit row first, then the USDA rows, each group ranked by itself', () => {
    const out = mergeSearchResults('oat', [local('Rolled oats', 'a'), local('Oats, cooked', 'b')], [usda('Oatmeal', '11'), usda('Oat', '12')], []);
    expect(names(out)).toEqual(['Oats, cooked', 'Rolled oats', 'usda:Oat', 'usda:Oatmeal']);
  });
  it('adding USDA rows never changes where a Sovafit row is', () => {
    const rows = [local('Oats, cooked', 'a'), local('Rolled oats', 'b')];
    const before = mergeSearchResults('oats', rows, [], []);
    const after = mergeSearchResults('oats', rows, [usda('Oats', '11'), usda('Oat bran, raw', '12')], []);
    expect(before).toHaveLength(2);
    expect(after).toHaveLength(4);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.slice(before.length).every((x) => x.hit !== null)).toBe(true);
  });
  it('two words: a USDA row matching both goes above Sovafit rows that match only one, which stay below', () => {
    const rows = [local('Peanut, raw', 'a'), local('Butter, salted', 'b')];
    expect(names(mergeSearchResults('peanut butter', rows, [], []))).toEqual(['Peanut, raw', 'Butter, salted']);
    // The USDA rows are still trimmed as before: one that matches a single word goes when another matches both.
    const after = mergeSearchResults('peanut butter', rows, [usda('Peanut butter, smooth', '11'), usda('Butter cookies', '12')], []);
    expect(names(after)).toEqual(['usda:Peanut butter, smooth', 'Peanut, raw', 'Butter, salted']);
  });
  it('two words: a Sovafit row matching both keeps its place when USDA arrives', () => {
    const rows = [local('Peanut butter', 'a'), local('Butter, salted', 'b')];
    const after = mergeSearchResults('peanut butter', rows, [usda('Peanut butter, smooth', '11')], []);
    expect(names(after)[0]).toBe('Peanut butter');
  });
  it('a Sovafit row the database scored as holding every word counts as full, whatever its name says', () => {
    const rows = [{ ...local('Curd', 'a'), score: 1.5 }];
    expect(names(mergeSearchResults('greek dahi', rows, [usda('Greek dahi', '11')], []))).toEqual(['Curd', 'usda:Greek dahi']);
  });
  it('two words: a Sovafit row matching both still drops the USDA rows that match only one', () => {
    const after = mergeSearchResults('peanut butter', [local('Peanut butter', 'a')], [usda('Butter cookies', '12')], []);
    expect(names(after)).toEqual(['Peanut butter']);
  });
});

describe('searchStepsShown: the steps show only when USDA is the one thing still out, after about a second', () => {
  const on = { waited: true, ownReady: true, localDone: true, usdaPending: true };
  it('shows once the wait is over, your foods and Sovafit foods are in and USDA is still out', () => {
    expect(SEARCH_STEPS_AFTER_MS).toBe(1000);
    expect(searchStepsShown(on)).toBe(true);
  });
  it('never in the first second, never when USDA has answered or failed', () => {
    expect(searchStepsShown({ ...on, waited: false })).toBe(false);
    expect(searchStepsShown({ ...on, usdaPending: false })).toBe(false);
  });
  it('never ticks a step that has not finished: no steps while your foods or Sovafit foods are still loading', () => {
    expect(searchStepsShown({ ...on, ownReady: false })).toBe(false);
    expect(searchStepsShown({ ...on, localDone: false })).toBe(false);
  });
});

describe('the product named is in the first three rows (Luis, 2 Jan: "Eggos waffles protein")', () => {
  const noise = ['Egg curry', 'Waffles, plain', 'Yogurt, plain', 'Protein powder', 'Greek salad'].map((n) => ({ ...ref(n), sourceId: `sov-in:${n}` }));
  const cases: [string, string, string][] = [
    ['eggos waffles protein', 'Protein waffles', 'Eggo'],
    ['eggo waffles', 'Homestyle waffles', 'Eggo'],
    ['chobani greek yogurt', 'Greek yogurt, vanilla', 'Chobani'],
    ['oikos triple zero', 'Triple Zero nonfat yogurt', 'Oikos'],
    ['quest protein bar', 'Protein bar, cookie dough', 'Quest'],
  ];
  it.each(cases)('%s', (term, name, brand) => {
    const rows = inlineFoodRows(term, [], noise, [{ ...hit(name), fdcId: '77', brand }]);
    expect(rows.findIndex((r) => r.kind === 'hit' && r.hit.fdcId === '77')).toBeLessThan(3);
    expect(rows.findIndex((r) => r.kind === 'hit' && r.hit.fdcId === '77')).toBeGreaterThanOrEqual(0);
  });
  it('one word keeps the old order: Sovafit rows first, then USDA', () => {
    expect(inlineFoodRows('egg', [], [{ ...ref('Egg curry'), sourceId: 'sov-in:e' }], [{ ...hit('Egg, raw'), fdcId: '9' }]).map((r) => r.kind)).toEqual(['ref', 'hit']);
  });
});

describe('old rows while the next search loads', () => {
  const h = (name: string, brand: string | null = null): FoodHit => ({ ...hit(name), fdcId: name, brand });
  it('keeps the USDA rows that still hold every word, and drops the rest', () => {
    expect(keptHits('eggo waf', [h('Waffles', 'Eggo'), h('Egg, raw')])?.map((x) => x.name)).toEqual(['Waffles']);
    expect(keptHits('rice', [h('Waffles', 'Eggo')])).toEqual([]);
    expect(keptHits('rice', null)).toBeNull();
  });
});

describe('heldSearch: the Sovafit foods are asked sooner, USDA no sooner than before', () => {
  it('waits, then searches only if the text is still wanted', async () => {
    vi.useFakeTimers();
    try {
      const search = vi.fn(async () => [1]);
      let alive = true;
      const held = heldSearch(search, 150, () => alive)('rice');
      await vi.advanceTimersByTimeAsync(149);
      expect(search).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await held).toEqual([1]);
      const dropped = heldSearch(search, 150, () => alive)('ric');
      alive = false;
      await vi.advanceTimersByTimeAsync(150);
      expect(await dropped).toEqual([]);
      expect(search).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
