import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real useProgressFacts, rendered with the fake hook runtime (Manager, 27 Dec 2026): when the award of the latest
// workout arrives, the training data and the sticker book are read again. Until BOTH have answered from that read,
// Today's tiles must not show numbers: the training data alone would put the new streak next to the old sticker.
// The upload sets `need` for this already, but `need` is lost when the app closes or Today mounts again.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
vi.mock('expo-router', () => ({ useIsFocused: () => true }));
const waiting = vi.hoisted(() => ({ ids: ['log-1'] as string[] }));
vi.mock('@caltracker/shared', async (orig) => ({
  ...(await orig<typeof import('@caltracker/shared')>()),
  awaitingLogIds: () => waiting.ids,
  progressFacts: () => ({ updating: false, behind: false }),
}));
const api = vi.hoisted(() => ({ deviceZone: () => 'UTC', fetchAwardedLogIds: vi.fn() }));
vi.mock('./progress-hub-api', () => api);
vi.mock('./session', () => ({ useSession: () => ({ session: { user: { id: 'u1' } }, workspace: { workspaceId: 'w1' } }) }));
vi.mock('./use-active-log', () => ({ useActiveLog: () => ({ log: null, pending: [] }) }));
vi.mock('./use-units', () => ({ useUnits: () => 'lb' }));
type Load = { status: 'loading' | 'ready' | 'offline'; data: object | null; answeredFor: number | null; freshFor: number | null };
const loads = vi.hoisted((): { hub: Load; album: Load; keys: number[] } => ({
  hub: { status: 'ready', data: { finished: [] }, answeredFor: 0, freshFor: 0 },
  album: { status: 'ready', data: { awards: [], stats: null }, answeredFor: 0, freshFor: 0 },
  keys: [],
}));
vi.mock('./use-progress-data', () => ({
  useHub: (key: number) => {
    loads.keys.push(key);
    return loads.hub;
  },
  useAlbum: () => loads.album,
}));

const { mount, unmount } = await import('./fake-hooks');
const { useProgressFacts } = await import('./use-progress-facts');
const { UPDATING_RETRY_MS } = await import('./progress-hub-logic');
type Out = ReturnType<typeof useProgressFacts>;
const fresh = (load: Load, key: number): Load => ({ ...load, status: 'ready', answeredFor: key, freshFor: key });

beforeEach(() => {
  vi.useFakeTimers();
  waiting.ids = ['log-1'];
  loads.hub = { status: 'ready', data: { finished: [] }, answeredFor: 0, freshFor: 0 };
  loads.album = { status: 'ready', data: { awards: [], stats: null }, answeredFor: 0, freshFor: 0 };
  loads.keys = [];
  api.fetchAwardedLogIds.mockReset();
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('useProgressFacts: the award arrives on a Today that never saw the upload', () => {
  it('reads both again and tells the tiles to wait until both have answered from that read', async () => {
    api.fetchAwardedLogIds.mockResolvedValue(new Set(['log-1']));
    const view = mount(() => useProgressFacts(0));
    const out = () => view.result() as Out;
    // Opened after the upload (the app was closed, or Today mounted again): nothing to wait for yet.
    expect(out().afterUpload).toBe('none');
    expect(loads.keys.at(-1)).toBe(0);

    await vi.advanceTimersByTimeAsync(UPDATING_RETRY_MS[0]);
    expect(api.fetchAwardedLogIds).toHaveBeenCalledWith('u1', 'w1', ['log-1']);
    // The award is in: load 1 is out, and the old answers (load 0) no longer count.
    expect(loads.keys.at(-1)).toBe(1);
    expect(out().afterUpload).toBe('loading');

    // The training data answers first: the new streak is in, the sticker book is still the old one.
    waiting.ids = [];
    loads.hub = fresh(loads.hub, 1);
    view.rerender();
    expect(out().afterUpload).toBe('loading');

    loads.album = fresh(loads.album, 1);
    view.rerender();
    expect(out().afterUpload).toBe('none');
  });

  it('no award yet: asks again later and leaves the tiles alone', async () => {
    api.fetchAwardedLogIds.mockResolvedValue(new Set());
    const view = mount(() => useProgressFacts(0));
    await vi.advanceTimersByTimeAsync(UPDATING_RETRY_MS[0]);
    expect(api.fetchAwardedLogIds).toHaveBeenCalledTimes(1);
    expect((view.result() as Out).afterUpload).toBe('none');
    expect(loads.keys.at(-1)).toBe(0);
    await vi.advanceTimersByTimeAsync(UPDATING_RETRY_MS[1]);
    expect(api.fetchAwardedLogIds).toHaveBeenCalledTimes(2);
  });
});
