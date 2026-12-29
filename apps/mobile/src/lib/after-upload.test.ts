// Today's Streak and Newest sticker tiles after a workout that was finished offline has uploaded (Manager, 27 Dec
// 2026): the tiles stay off the saved numbers until a load that STARTED after the upload has succeeded. The order of
// events is replayed here with the real rules (cached-load-logic.ts, afterUpload, tilesShow).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answeredFresh, answeredOffline, firstState, type LoadState } from './cached-load-logic';
import { afterUpload } from './progress-hub-logic';
import { tilesShow } from './today-logic';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const KEY = 'user:workspace';
type Numbers = { workouts: number };
const OLD: Numbers = { workouts: 0 };
const NEW: Numbers = { workouts: 1 };

/** Both loads (training data, sticker book) answered offline at app start, with the saved copy: the workout is not in it. */
const offlineStart = (): LoadState<Numbers> => answeredOffline(firstState<Numbers>(KEY), KEY, OLD, 0);
/** What the tiles show: `uploading` and the loads as the hook sees them (shared progressFacts: updating, behind). */
const tiles = (uploading: boolean, need: number | null, hub: LoadState<Numbers>, album: LoadState<Numbers>) => {
  const offline = hub.status === 'offline' || album.status === 'offline';
  return tilesShow({ updating: !offline && uploading, behind: offline && uploading }, afterUpload(need, [hub, album]));
};

describe('the saved copy and the server answers (cached-load-logic)', () => {
  it('remembers which load gave the answer on screen, and which gave the data its last server copy', () => {
    let s = firstState<Numbers>(KEY);
    expect(s).toEqual({ key: KEY, data: null, status: 'loading', answeredFor: null, freshFor: null });
    s = answeredFresh(KEY, NEW, 3);
    expect(s).toEqual({ key: KEY, data: NEW, status: 'ready', answeredFor: 3, freshFor: 3 });
    // A later load fails: the data stays, and still says which load it came from.
    s = answeredOffline(s, KEY, OLD, 5);
    expect(s).toEqual({ key: KEY, data: NEW, status: 'offline', answeredFor: 5, freshFor: 3 });
  });

  it('a failed load for someone else starts from that person\'s saved copy, which is no server copy', () => {
    const s = answeredOffline(answeredFresh('other', NEW, 2), KEY, OLD, 4);
    expect(s).toEqual({ key: KEY, data: OLD, status: 'offline', answeredFor: 4, freshFor: null });
  });
});

describe('after the upload of a workout finished offline', () => {
  it('offline with the workout still on the phone: "Shows when you’re online."', () => {
    expect(tiles(true, null, offlineStart(), offlineStart())).toBe('online-only');
  });

  it('signal back, upload done, the reload not answered yet: "Updating…", never the old numbers', () => {
    // The loads still hold the answer from before (offline, the saved copy); the upload asked for load 1.
    expect(tiles(false, 1, offlineStart(), offlineStart())).toBe('updating');
    // One of the two has answered: still waiting for the other.
    expect(tiles(false, 1, answeredFresh(KEY, NEW, 1), offlineStart())).toBe('updating');
  });

  it('an answer from a load that started BEFORE the upload does not count, even a good one', () => {
    expect(tiles(false, 1, answeredFresh(KEY, OLD, 0), answeredFresh(KEY, OLD, 0))).toBe('updating');
  });

  it('the reload succeeds: the numbers', () => {
    expect(tiles(false, 1, answeredFresh(KEY, NEW, 1), answeredFresh(KEY, NEW, 1))).toBe('numbers');
    // A load that started later still counts (opening Today again, pull to refresh).
    expect(tiles(false, 1, answeredFresh(KEY, NEW, 2), answeredFresh(KEY, NEW, 1))).toBe('numbers');
  });

  it('the reload fails (offline again): "Shows when you’re online.", not the old numbers', () => {
    const hub = answeredOffline(offlineStart(), KEY, OLD, 1);
    const album = answeredOffline(offlineStart(), KEY, OLD, 1);
    expect(tiles(false, 1, hub, album)).toBe('online-only');
    // Only one failed, the other is still out or came back: the numbers would not agree yet.
    expect(tiles(false, 1, hub, offlineStart())).toBe('online-only');
    expect(tiles(false, 1, hub, answeredFresh(KEY, NEW, 1))).toBe('online-only');
  });

  it('the whole order: offline finish, signal back, failed reload, then a reload that works, then offline again', () => {
    let hub = offlineStart();
    let album = offlineStart();
    const seen: string[] = [];
    seen.push(tiles(true, null, hub, album)); // finished offline
    seen.push(tiles(false, 1, hub, album)); // uploaded; reload 1 is out
    hub = answeredOffline(hub, KEY, OLD, 1);
    album = answeredOffline(album, KEY, OLD, 1);
    seen.push(tiles(false, 1, hub, album)); // reload 1 failed
    hub = answeredFresh(KEY, NEW, 2);
    seen.push(tiles(false, 1, hub, album)); // the next load: training data in, book not yet
    album = answeredFresh(KEY, NEW, 2);
    seen.push(tiles(false, 1, hub, album)); // both in
    hub = answeredOffline(hub, KEY, OLD, 3);
    album = answeredOffline(album, KEY, OLD, 3);
    seen.push(tiles(false, 1, hub, album)); // offline later: the saved numbers now count the workout
    expect(seen).toEqual(['online-only', 'updating', 'online-only', 'online-only', 'numbers', 'numbers']);
    expect(hub.data).toBe(NEW);
  });

  it('no upload finished: the loads change nothing (as before)', () => {
    expect(afterUpload(null, [offlineStart(), offlineStart()])).toBe('none');
    expect(tiles(false, null, offlineStart(), offlineStart())).toBe('numbers');
    expect(tilesShow({ updating: false, behind: false })).toBe('numbers');
  });

  it('a workout that is uploading or being awarded still says "Updating…", and one still on the phone offline its own words', () => {
    expect(tilesShow({ updating: true, behind: false }, 'failed')).toBe('updating');
    expect(tilesShow({ updating: false, behind: true }, 'loading')).toBe('online-only');
  });
});

describe('how it is wired', () => {
  it('the hook asks for the next load when an upload finishes, and tells only Today\'s tiles', () => {
    const hook = read('./use-progress-facts.ts');
    // Noticed while drawing (no effect in between), so the old numbers never get a frame.
    expect(hook).toMatch(/if \(wasUploading !== uploading\) \{\s*setWasUploading\(uploading\);\s*if \(wasUploading\) \{\s*setReload\(reload \+ 1\);\s*setNeed\(refreshKey \+ reload \+ 1\);\s*\}\s*\}/);
    expect(hook).toContain('const hub = useHub(refreshKey + reload);');
    expect(hook).toContain('const album = useAlbum(refreshKey + reload);');
    expect(hook).toContain('afterUpload: afterUpload(need, [hub, album])');
    // The shared facts (Progress, Consistency, Zoo) do not get it.
    const facts = hook.slice(hook.indexOf('progressFacts({'), hook.indexOf('// An upload just finished'));
    expect(facts).not.toContain('need');
    const cards = read('../components/today/today-cards.tsx');
    expect(cards).toContain('const { facts, hub, album, afterUpload } = useProgressFacts(refreshKey);');
    expect(cards).toContain('const show = tilesShow(facts, afterUpload);');
    for (const screen of ['../app/(app)/zoo.tsx', '../app/(app)/(tabs)/progress.tsx', '../app/(app)/progress-detail/consistency.tsx']) expect(read(screen)).not.toContain('afterUpload');
  });

  it('a load notes the refresh key it started with, and every answer goes through the rules above', () => {
    const load = read('./use-cached-load.ts');
    expect(load).toContain('const startedFor = fns.current.refreshKey;');
    expect(load).toContain('setState(answeredFresh(key, fresh, startedFor));');
    expect(load).toContain('setState((s) => answeredOffline(s, key, cached, startedFor));');
    expect(load.split('setState(').length - 1).toBe(3);
  });
});
