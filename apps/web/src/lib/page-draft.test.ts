// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearDeviceCopies } from './device-copies';
import {
  DEPLOY_RELOAD_GAP_MS,
  DEPLOY_RELOAD_KEY,
  PAGE_DRAFT_MAX_AGE_MS,
  decodePageDraft,
  encodePageDraft,
  fingerprint,
  mayReloadForDeploy,
  pageDraftKey,
  prunePageDrafts,
  readPageDraft,
  reloadAfterDeploy,
  reloadingForDeploy,
  restorableValue,
  stalePageDraftKeys,
  writePageDraft,
} from './page-draft';

const NOW = 1_800_000_000_000;
const LOADED = NOW - 1_000;
const draft = (over: Partial<Parameters<typeof encodePageDraft>[0]> = {}) =>
  encodePageDraft({ userId: 'coach-a', savedAt: LOADED - 5_000, base: 'b1', value: { name: 'Legs' }, ...over });
const check = { userId: 'coach-a', base: 'b1', now: NOW, loadedAt: LOADED, navType: 'reload' };

describe('restorableValue', () => {
  it('brings back a draft written before this reload', () => {
    expect(restorableValue(draft(), check)).toEqual({ name: 'Legs' });
  });

  it("never brings back another coach's draft", () => {
    expect(restorableValue(draft({ userId: 'coach-b' }), check)).toBeNull();
  });

  it('drops a draft whose saved copy changed since (saved in another tab)', () => {
    expect(restorableValue(draft({ base: 'b0' }), check)).toBeNull();
  });

  it('only on a reload, and only for a draft from before this load', () => {
    expect(restorableValue(draft(), { ...check, navType: 'navigate' })).toBeNull();
    expect(restorableValue(draft(), { ...check, navType: 'back_forward' })).toBeNull();
    expect(restorableValue(draft(), { ...check, navType: undefined })).toBeNull();
    expect(restorableValue(draft({ savedAt: LOADED + 1 }), check)).toBeNull();
  });

  it('drops old and broken drafts', () => {
    expect(restorableValue(draft({ savedAt: NOW - PAGE_DRAFT_MAX_AGE_MS - 1 }), { ...check, loadedAt: NOW })).toBeNull();
    expect(restorableValue('not json', check)).toBeNull();
    expect(restorableValue(JSON.stringify({ v: 2, userId: 'coach-a', savedAt: 1, base: 'b1', value: 1 }), check)).toBeNull();
    expect(restorableValue(null, check)).toBeNull();
  });
});

describe('encode / decode', () => {
  it('round-trips', () => {
    expect(decodePageDraft(draft())).toEqual({ userId: 'coach-a', savedAt: LOADED - 5_000, base: 'b1', value: { name: 'Legs' } });
  });
});

describe('fingerprint', () => {
  it('is stable and tells different copies apart', () => {
    expect(fingerprint('{"a":1}')).toBe(fingerprint('{"a":1}'));
    expect(fingerprint('{"a":1}')).not.toBe(fingerprint('{"a":2}'));
    expect(fingerprint('')).not.toBe(fingerprint(' '));
  });
});

describe('keys and pruning', () => {
  beforeEach(() => sessionStorage.clear());

  it('names the coach, the page and the thing on it', () => {
    expect(pageDraftKey('coach-a', '/workouts/new', 'workout:new:library')).toBe('caltracker:page-draft:coach-a:/workouts/new:workout:new:library');
  });

  it("finds another coach's, old and broken drafts", () => {
    const stored = [
      { key: pageDraftKey('coach-a', '/p', 's'), raw: draft() },
      { key: pageDraftKey('coach-b', '/p', 's'), raw: draft({ userId: 'coach-b' }) },
      { key: pageDraftKey('coach-a', '/old', 's'), raw: draft({ savedAt: NOW - PAGE_DRAFT_MAX_AGE_MS - 1 }) },
      { key: pageDraftKey('coach-a', '/broken', 's'), raw: '{' },
      // Stored under coach A's key but written for coach B.
      { key: pageDraftKey('coach-a', '/odd', 's'), raw: draft({ userId: 'coach-b' }) },
      { key: 'unrelated', raw: 'x' },
    ];
    expect(stalePageDraftKeys(stored, { userId: 'coach-a', now: NOW })).toEqual([
      pageDraftKey('coach-b', '/p', 's'),
      pageDraftKey('coach-a', '/old', 's'),
      pageDraftKey('coach-a', '/broken', 's'),
      pageDraftKey('coach-a', '/odd', 's'),
    ]);
  });

  it('prune and sign-out clear storage', () => {
    const mine = pageDraftKey('coach-a', '/p', 's');
    const theirs = pageDraftKey('coach-b', '/p', 's');
    writePageDraft(mine, { userId: 'coach-a', savedAt: Date.now(), base: 'b', value: 1 });
    writePageDraft(theirs, { userId: 'coach-b', savedAt: Date.now(), base: 'b', value: 1 });
    sessionStorage.setItem('other', 'kept');
    prunePageDrafts('coach-a');
    expect(readPageDraft(mine)).not.toBeNull();
    expect(readPageDraft(theirs)).toBeNull();
    clearDeviceCopies('coach-a');
    expect(readPageDraft(mine)).toBeNull();
    expect(sessionStorage.getItem('other')).toBe('kept');
  });
});

describe('reloading after a deploy', () => {
  beforeEach(() => sessionStorage.clear());

  it('reloads at most once a minute', () => {
    expect(mayReloadForDeploy(null, NOW)).toBe(true);
    expect(mayReloadForDeploy(String(NOW - 1_000), NOW)).toBe(false);
    expect(mayReloadForDeploy(String(NOW - DEPLOY_RELOAD_GAP_MS - 1), NOW)).toBe(true);
    expect(mayReloadForDeploy('garbage', NOW)).toBe(true);
    // A clock that went backwards doesn't block it forever.
    expect(mayReloadForDeploy(String(NOW + 60_000), NOW)).toBe(true);
  });

  it('reloads once, remembers it, and quiets the leave prompts', () => {
    // jsdom can't navigate (it only logs that); what matters is the decision and what is remembered.
    expect(reloadAfterDeploy(NOW)).toBe(true);
    expect(sessionStorage.getItem(DEPLOY_RELOAD_KEY)).toBe(String(NOW));
    expect(reloadingForDeploy()).toBe(true);
    // The reloaded page failing again straight away: no loop, the reload button shows instead.
    expect(reloadAfterDeploy(NOW + 5_000)).toBe(false);
  });
});
