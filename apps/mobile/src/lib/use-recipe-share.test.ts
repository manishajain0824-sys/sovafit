import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => ({ ...(await orig<object>()), ...(await import('./fake-hooks')).hooks }));
let onAppState: (s: string) => void = () => undefined;
vi.mock('react-native', () => ({ AppState: { addEventListener: (_e: string, fn: (s: string) => void) => ((onAppState = fn), { remove: () => undefined }) } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'post-1' }));
// In view all the time here: the effect runs when it changes.
vi.mock('./use-focus-effect', async () => {
  const { hooks } = await import('./fake-hooks');
  return { useFocusEffect: (fn: () => void) => hooks.useEffect(fn, [fn]) };
});
const fetch = vi.fn();
vi.mock('./community-recipes-api', () => ({
  fetchRecipeShare: (...a: unknown[]) => fetch(...a) as Promise<unknown>,
  shareRecipe: vi.fn(),
  stopSharedRecipe: vi.fn(),
  updateSharedRecipe: vi.fn(),
  RecipeShareError: class extends Error {
    constructor(
      readonly code: string,
      readonly noSignal: boolean,
    ) {
      super(code);
    }
  },
}));

const { mount, unmount } = await import('./fake-hooks');
const { useRecipeShare } = await import('./use-recipe-share');
const { RecipeShareError } = await import('./community-recipes-api');

const result = (view: { result: () => unknown }) => view.result() as ReturnType<typeof useRecipeShare>;
const info = { isSavedCopy: false, reshareBlocked: false, shares: [] };
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  fetch.mockReset().mockResolvedValue(info);
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('useRecipeShare', () => {
  it('reads nothing when there is nothing to share', async () => {
    const view = mount(() => useRecipeShare('me', null, null));
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(result(view).actions).toBeNull();
  });

  it('reads my share when the page shows, again after a save and when the app comes back', async () => {
    let updatedAt = 'a';
    const view = mount(() => useRecipeShare('me', 'r1', updatedAt));
    await settle();
    expect(fetch).toHaveBeenCalledWith('me', 'r1');
    expect(result(view).view.info).toEqual(info);
    expect(fetch).toHaveBeenCalledTimes(1);
    updatedAt = 'b';
    view.rerender();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    onAppState('active');
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('with no signal it tries again every few seconds until a read works', async () => {
    fetch.mockRejectedValueOnce(new RecipeShareError('x', true));
    const view = mount(() => useRecipeShare('me', 'r1', 'a'));
    await settle();
    expect(result(view).view.offline).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(result(view).view).toMatchObject({ offline: false, info });
    await vi.advanceTimersByTimeAsync(20000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
