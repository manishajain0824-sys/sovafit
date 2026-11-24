// Unsaved work on a coach page, kept in this tab (sessionStorage) while it is unsaved, so a reload brings it back.
// The reload that matters most is the one after a deploy: a page loaded before it can't save any more
// (`stale_deploy`), so the page reloads itself once (reloadAfterDeploy) and the draft is put back with a small
// "Restored your unsaved changes" note.
//
// A draft belongs to one coach (the key and the stored copy both name them; another coach's is never used), one page
// (its address) and one thing on it (`scope`: "workout", "assign-program", ...). It also names the saved copy it grew
// from (`base`): when that changed meanwhile (saved in another tab), the draft is dropped instead of undoing that
// save. It is used only on a reload of the page it was written on, and only when it was written before that load, so
// leaving with "Discard" and coming back later never brings old changes back. Saving (nothing unsaved) removes it, and
// so does signing out (drafts hold client data). The live session logger keeps its own copies (session-draft.ts).

export const PAGE_DRAFT_PREFIX = 'caltracker:page-draft:';
export const PAGE_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** When this tab last reloaded itself after a deploy: it does so at most once a minute, so it can never loop. */
export const DEPLOY_RELOAD_KEY = 'caltracker:deploy-reload-at';
export const DEPLOY_RELOAD_GAP_MS = 60_000;

export type PageDraft = { userId: string; savedAt: number; base: string; value: unknown };

export const pageDraftKey = (userId: string, page: string, scope: string) => `${PAGE_DRAFT_PREFIX}${userId}:${page}:${scope}`;

/** A short stand-in for a saved copy (FNV-1a over the text, with its length): enough to tell "changed since". */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}.${text.length.toString(36)}`;
}

export function encodePageDraft(d: PageDraft): string {
  return JSON.stringify({ v: 1, ...d });
}

export function decodePageDraft(raw: string | null): PageDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof PageDraft | 'v', unknown>> | null;
    if (!v || v.v !== 1 || typeof v.userId !== 'string' || typeof v.savedAt !== 'number' || typeof v.base !== 'string' || !('value' in v)) return null;
    return { userId: v.userId, savedAt: v.savedAt, base: v.base, value: v.value };
  } catch {
    return null;
  }
}

export type RestoreCheck = {
  userId: string;
  base: string;
  now: number;
  /** When this page load started (performance.timeOrigin): the draft must be older. */
  loadedAt: number;
  /** How this page was opened (PerformanceNavigationTiming.type): only a reload brings a draft back. */
  navType: string | undefined;
};

/** The kept value to put back on this page now, or null (and the draft should go). */
export function restorableValue(raw: string | null, o: RestoreCheck): unknown {
  const d = decodePageDraft(raw);
  if (!d) return null;
  if (d.userId !== o.userId || d.base !== o.base) return null;
  if (o.navType !== 'reload' || d.savedAt >= o.loadedAt || o.now - d.savedAt > PAGE_DRAFT_MAX_AGE_MS) return null;
  return d.value;
}

/** Keys to remove when the app loads: broken, another coach's, or too old. */
export function stalePageDraftKeys(stored: readonly { key: string; raw: string }[], o: { userId: string; now: number }): string[] {
  return stored
    .filter((s) => s.key.startsWith(PAGE_DRAFT_PREFIX))
    .filter((s) => {
      const d = decodePageDraft(s.raw);
      return !d || d.userId !== o.userId || !s.key.startsWith(`${PAGE_DRAFT_PREFIX}${o.userId}:`) || o.now - d.savedAt > PAGE_DRAFT_MAX_AGE_MS;
    })
    .map((s) => s.key);
}

/** True when this tab hasn't reloaded itself for a deploy in the last minute (`last`: the stored time, if any). */
export function mayReloadForDeploy(last: string | null, now: number): boolean {
  const at = last === null ? NaN : Number(last);
  return !Number.isFinite(at) || now - at > DEPLOY_RELOAD_GAP_MS || at > now;
}

// ---- Storage (the page works as before when it is blocked: private windows, full storage) ----

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readPageDraft(key: string): string | null {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writePageDraft(key: string, d: PageDraft): void {
  try {
    store()?.setItem(key, encodePageDraft(d));
  } catch {
    // Not kept; saving still works.
  }
}

export function removePageDraft(key: string): void {
  try {
    store()?.removeItem(key);
  } catch {
    // Nothing to do.
  }
}

function allPageDrafts(): { key: string; raw: string }[] {
  const s = store();
  if (!s) return [];
  const out: { key: string; raw: string }[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (!key?.startsWith(PAGE_DRAFT_PREFIX)) continue;
      const raw = s.getItem(key);
      if (raw !== null) out.push({ key, raw });
    }
  } catch {
    // Unreadable: nothing kept.
  }
  return out;
}

/** Every kept draft in this tab (signing out: they hold client data). */
export function clearPageDrafts(): void {
  for (const { key } of allPageDrafts()) removePageDraft(key);
}

/** Drops broken, other coaches' and old drafts (on app load). */
export function prunePageDrafts(userId: string, now = Date.now()): void {
  for (const key of stalePageDraftKeys(allPageDrafts(), { userId, now })) removePageDraft(key);
}

// ---- Reloading after a deploy ----

let reloading = false;
/** How many mounted pages hold a kept, unsaved draft right now (usePageDraft). */
let keptDrafts = 0;

export function noteKeptDraft(delta: 1 | -1): void {
  keptDrafts = Math.max(0, keptDrafts + delta);
}

/** True while some page on screen keeps its unsaved changes as a draft (a reload brings them back). */
export function draftsKept(): boolean {
  return keptDrafts > 0;
}

/** True while the page is reloading itself after a deploy: the "Leave page?" prompts stay quiet (the draft is kept). */
export function reloadingForDeploy(): boolean {
  return reloading;
}

/**
 * After a `stale_deploy` save: reload once to pick up the new version (drafts are already kept, they come back after
 * the load). Returns false, without reloading, when this tab already did so in the last minute (the page then shows the
 * reload message and button as before).
 */
export function reloadAfterDeploy(now = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  const s = store();
  let last: string | null = null;
  try {
    last = s?.getItem(DEPLOY_RELOAD_KEY) ?? null;
  } catch {
    // Unreadable: treated as never.
  }
  if (!s || !mayReloadForDeploy(last, now)) return false;
  try {
    s.setItem(DEPLOY_RELOAD_KEY, String(now));
  } catch {
    // Can't remember it, so it could loop: don't reload.
    return false;
  }
  reloadKeepingDrafts();
  return true;
}

/** Reloads now (the Reload button too) without the "Leave page?" prompts: unsaved work is kept and comes back. */
export function reloadKeepingDrafts(): void {
  reloading = true;
  window.location.reload();
}
