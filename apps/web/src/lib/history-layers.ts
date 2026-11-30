'use client';

/**
 * Browser history for everything that covers the page: pop-ups, sheets, menus, full-screen editors, and the
 * "unsaved changes" guard (docs/design/ui-rules.md §8 "Back and swipe-back go exactly one step").
 *
 * Each open layer is one history entry on top of the page's own. Back (the button, iOS swipe-back, Android back)
 * then closes the top layer and nothing else; closing a layer any other way (×, Esc, Done, Save) steps back over its
 * entry, so Forward never reopens it. A page with unsaved changes keeps one invisible "guard" entry under its layers:
 * Back from the page itself asks "Discard changes?" first.
 *
 * How it stays in step with Next.js's router:
 * - Every entry gets a number (`ctSeq`), so a Back can tell which layers it went past.
 * - While this module is stepping back, other history writes (a Link's push, router.replace) wait until it is done,
 *   so a "close the menu, then go to the page" can't be undone by the close.
 * - Stepping back over layers that didn't change the address is hidden from the router (same page, nothing to load).
 * - A layer's `?sheet=<id>` is kept from the router too: written with the router's own history state, so its
 *   history patch doesn't take it for a navigation, and its closing step is hidden. Told, the router "restores" to
 *   the new address, which throws away a server action still saving (its fresh data is never shown) and loads the
 *   page again from a request that can start before the save has landed: the calendar lost a workout just added
 *   when its ⋯ "Move to…" opened while the add was still saving. The router's own writes while one is open keep the
 *   `?sheet=` (withOpen).
 *
 * `useHistoryLayer` (AdaptiveDialog) is built on the same stack: its entries also put `?sheet=<id>` in the address.
 */

import { reloadingForDeploy } from './page-draft';

type BackResult = boolean | void | Promise<boolean | void>;

type Entry = {
  seq: number;
  /** A layer (pop-up, sheet, menu, full-screen editor) or the page's unsaved-changes guard. */
  kind: 'layer' | 'guard';
  /** Shown in the address while open (`?<param>=<id>`), for useHistoryLayer. */
  address?: { param: string; id: string };
  /** Back went past it. Return false to stay open (asking first): the entry goes back on. */
  onBack?: () => BackResult;
  /** The address when it was pushed. */
  href: string;
  /** The address under it (where closing it lands): its own minus `?<param>=<id>`, the one Next's router knows. */
  under?: string;
  /** Closed by the app: step back over it once nothing open is above it. */
  closing: boolean;
  /** Written to history (false while a push waits its turn). */
  pushed: boolean;
  /** Where focus goes back to when Back closes it: what had focus when it opened, then whatever opened the layer under it. */
  openers?: HTMLElement[];
};

export type LayerHandle = {
  /** The layer closed some other way: step back over its entry. Resolves once done (await it before navigating). */
  release: () => Promise<void>;
};

const SEQ = 'ctSeq';
/** How long to wait for a step back the browser never reports (out of range) before carrying on. */
const TRAVERSAL_TIMEOUT_MS = 700;
/**
 * The same for a step over entries this page pushed itself, which the browser always has: it is only slow (a real
 * iPad, a busy page). Giving up early there let the step land late, after the next navigation had started, and the
 * router's "restore" for it threw that navigation away.
 */
const OWN_TRAVERSAL_TIMEOUT_MS = 4_000;
/** How long a dialog's own Escape handling gets to close it (React re-renders) before it counts as "stayed open". */
export const DECIDE_MS = 0;

let lastSeq = 0;
const nextSeq = () => (lastSeq = Math.max(Date.now(), lastSeq + 1));

/** Our entries on top of the current page, bottom first. The top one is the current history entry. */
const stack: Entry[] = [];
/** The number of the current history entry, as far as we know. */
let currentSeq = 0;
type Traversal = {
  /** Ours (not other code's history.back()). */
  own: boolean;
  /** Hide it from the router (and other listeners) as long as it stays on the same page. */
  hide: boolean;
  /** The page it started on: a step that leaves it is never hidden. */
  fromPath: string;
  done: (arrived: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
};
/** Steps back/forward asked of the browser and not yet reported by popstate, oldest first. */
const traversals: Traversal[] = [];
/** Layers deciding whether Back may close them. */
let deciding = 0;
/** History writes waiting for the traversals and decisions above to finish. */
let deferred: (() => void)[] = [];
let settleQueued = false;
/** Since when historySettling() has said yes (0: it doesn't). */
let settlingSince = 0;
/** The longest historySettling() says yes in one go (longer than any step's own timeout). */
const SETTLING_MAX_MS = 5_000;

/** True while this module writes history itself (so the wrappers don't treat it as the page's). */
let writing = false;

type Guard = {
  active: boolean;
  /** Ask "Discard changes?"; resolves true for Discard. */
  ask: () => Promise<boolean>;
  entry: Entry | null;
  /** The coach chose Discard (or saved and left): let the page go. */
  bypassed: boolean;
  /** Discard on Back with nothing behind the page in this tab: go here instead (its parent list). */
  onNoHistory?: () => void;
};
const guards = new Set<Guard>();

function seqOf(state: unknown): number {
  if (state && typeof state === 'object') {
    const n = (state as Record<string, unknown>)[SEQ];
    if (typeof n === 'number') return n;
  }
  return 0;
}

const blocked = () => traversals.length > 0 || deciding > 0;

function flush() {
  while (!blocked() && deferred.length > 0) {
    const next = deferred.shift()!;
    next();
  }
  if (!blocked()) {
    ensureGuards();
    queueSettle();
  }
}

/**
 * Steps `delta` entries (negative is back) and resolves once the browser reports it (true), or after a timeout when
 * it never does (false: out of range). Waits its turn behind other steps and decisions.
 */
function traverse(
  delta: number,
  { hide = false, then, own = false }: { hide?: boolean; then?: (arrived: boolean) => void; own?: boolean } = {},
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const run = () => {
      let settled = false;
      const done = (arrived: boolean) => {
        if (settled) return;
        settled = true;
        const i = traversals.findIndex((t) => t.done === done);
        if (i >= 0) {
          clearTimeout(traversals[i]!.timer);
          traversals.splice(i, 1);
        }
        // Before anything that waited runs.
        then?.(arrived);
        resolve(arrived);
        flush();
      };
      const wait = own ? OWN_TRAVERSAL_TIMEOUT_MS : TRAVERSAL_TIMEOUT_MS;
      traversals.push({ own: true, hide, fromPath: window.location.pathname, done, timer: setTimeout(() => done(false), wait) });
      // Looked up each time (not kept), so a test can stand in for the browser.
      window.history.go(delta);
    };
    if (blocked()) deferred.push(run);
    else run();
  });
}

/** The address with (or, `id` null, without) `?<param>=<id>`. */
function withParam(href: string, param: string, id: string | null): string {
  const url = new URL(href);
  if (id === null) url.searchParams.delete(param);
  else url.searchParams.set(param, id);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Pop-ups closed while they were in the address (`?sheet=<id>`). A write the router queued while one was open (a
 * server action's refresh mid-close) still carries its param: it is taken off, so the address never shows a closed
 * pop-up and the next one doesn't copy it.
 */
const closedAddresses = new Map<string, string>();
function withoutClosed(url: string | URL | null | undefined): string | URL | null | undefined {
  if (url == null || closedAddresses.size === 0) return url;
  const u = new URL(String(url), window.location.href);
  let changed = false;
  for (const [param, id] of closedAddresses) {
    const open = stack.some((e) => e.address?.param === param && e.address.id === id);
    if (!open && u.searchParams.get(param) === id) {
      u.searchParams.delete(param);
      changed = true;
    }
  }
  return changed ? `${u.pathname}${u.search}${u.hash}` : url;
}

/** The page a deferred push will land on: a write asked meanwhile belongs to that page. */
let pendingPushPath: string | null = null;

/**
 * The keys of Next.js's own part of a history entry's state: `__NA` (the app router can handle the entry) and its tree.
 * Its history patch passes a write that carries them straight through. Internal to Next, so a unit test reads them
 * from the installed Next (history-layers-next.test.ts): an upgrade that renames them fails there.
 */
export const NEXT_HISTORY_KEYS = ['__NA', '__PRIVATE_NEXTJS_INTERNALS_TREE'] as const;

/** Next.js's own part of the current entry's history state, empty before it has written one. */
function routerState(): Record<string, unknown> {
  const state = window.history.state as Record<string, unknown> | null;
  const own: Record<string, unknown> = {};
  for (const key of NEXT_HISTORY_KEYS) if (state?.[key] !== undefined) own[key] = state[key];
  return own;
}

/** The pop-up in the address that is open now (the top-most pushed one), if any. */
function openAddress(): { param: string; id: string } | undefined {
  for (let i = stack.length - 1; i >= 0; i--) {
    const e = stack[i]!;
    if (e.pushed && e.address) return e.address;
  }
  return undefined;
}

/**
 * The router writing the address while a pop-up in it is the current entry (a server action's refresh): it doesn't
 * know the `?sheet=<id>` (rawPush kept it out), so it is put back, or the address would show the pop-up as closed.
 */
function withOpen(url: string | URL | null | undefined): string | URL | null | undefined {
  const open = openAddress();
  if (url == null || !open || !topIsCurrent()) return url;
  const u = new URL(String(url), window.location.href);
  // Its own id, not just any: a leftover ?sheet= (a reload) names another pop-up.
  if (u.pathname !== window.location.pathname || u.searchParams.get(open.param) === open.id) return url;
  u.searchParams.set(open.param, open.id);
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The same page and parameters, whatever their order. */
function sameHref(a: string, b: string): boolean {
  const x = new URL(a, window.location.href);
  const y = new URL(b, window.location.href);
  const sorted = (u: URL) => [...u.searchParams].map(([k, v]) => `${k}=${v}`).sort().join('&');
  return x.origin === y.origin && x.pathname === y.pathname && x.hash === y.hash && sorted(x) === sorted(y);
}

/** `url` without the open pop-up's `?sheet=<id>`: the page's own address, for the page's entry under the layers. */
function withoutOpen(url: string | URL | null | undefined): string | URL | null | undefined {
  const open = openAddress();
  if (url == null || !open) return url;
  const u = new URL(String(url), window.location.href);
  if (u.searchParams.get(open.param) !== open.id) return url;
  u.searchParams.delete(open.param);
  return `${u.pathname}${u.search}${u.hash}`;
}

/** Writes history ourselves, through the (Next-patched) methods so the router's state and address stay in step. */
function write(fn: () => void) {
  writing = true;
  try {
    fn();
  } finally {
    writing = false;
  }
}

function rawPush(entry: Entry) {
  entry.seq = nextSeq();
  // It goes on top of history, so on top of the stack too (it may have waited behind later ones).
  const at = stack.indexOf(entry);
  if (at >= 0) stack.splice(at, 1);
  stack.push(entry);
  entry.pushed = true;
  let url: string | undefined;
  if (entry.address) {
    const { param, id } = entry.address;
    closedAddresses.delete(param);
    // A leftover ?sheet= (a shared link, a reload while open): off this entry first, so Back lands on the plain page.
    // Not the ?sheet= of a pop-up still open under this one: Back lands on that pop-up, with its address.
    const under = stack.some((e) => e !== entry && e.pushed && e.address?.param === param);
    if (!under && new URL(window.location.href).searchParams.has(param)) {
      const plain = withParam(window.location.href, param, null);
      // Without the router's state, so the router takes the plain address too (it loaded the page with the
      // ?sheet=, and never hears the closing step that lands here).
      const state = { ...(window.history.state as Record<string, unknown> | null) };
      for (const key of NEXT_HISTORY_KEYS) delete state[key];
      write(() => window.history.replaceState(state, '', plain));
    }
    url = withParam(window.location.href, param, id);
  }
  entry.under = window.location.href;
  entry.href = url ? new URL(url, window.location.href).href : window.location.href;
  // With the router's own state (Next's __NA and tree, as its patch would copy), so the patch passes it straight
  // through instead of making it a navigation (see the top of this file).
  write(() => window.history.pushState({ ...routerState(), [SEQ]: entry.seq }, '', url));
  currentSeq = entry.seq;
}

/** Run before every push: lets openLayer notice dialogs React already took out of the page. */
const beforePush = new Set<() => void>();
export function onBeforePush(fn: () => void) {
  beforePush.add(fn);
}

function push(entry: Entry) {
  for (const fn of beforePush) fn();
  // Closed layers still on top (a menu item that opens a dialog): step over them first, then push.
  settle();
  stack.push(entry);
  const run = () => {
    if (!stack.includes(entry) || entry.closing) {
      // Closed before it got its turn: never written.
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      return;
    }
    rawPush(entry);
  };
  if (blocked()) deferred.push(run);
  else run();
}

function topIsCurrent(): boolean {
  const top = stack[stack.length - 1];
  return top !== undefined && top.pushed && top.seq === currentSeq;
}

function queueSettle() {
  if (settleQueued) return;
  settleQueued = true;
  queueMicrotask(() => {
    settleQueued = false;
    settle();
  });
}

/** Steps back over the closed layers on top (all at once), and drops closed ones that history no longer holds. */
function settle() {
  if (blocked()) return;
  // Not pushed yet and closed already: nothing to undo.
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.closing && !stack[i]!.pushed) stack.splice(i, 1);
  if (!topIsCurrent()) {
    // The page moved on above our entries (a navigation): they are buried, not ours to step over any more.
    if (stack.length > 0 && stack.every((e) => e.seq !== currentSeq)) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.closing) stack.splice(i, 1);
    }
    return;
  }
  let n = 0;
  while (n < stack.length && stack[stack.length - 1 - n]!.closing) n++;
  if (n === 0) return;
  const over = stack.slice(stack.length - n);
  void traverse(-n, {
    own: true,
    then: (arrived) => {
      // The browser never reported it: count them gone anyway, so they are never stepped over twice.
      if (!arrived) for (const e of over) if (stack.includes(e)) stack.splice(stack.indexOf(e), 1);
    },
  });
}

/** Puts each active guard's entry under the layers: only when no layer is open, so the guard is always lowest. */
function ensureGuards() {
  if (blocked()) return;
  for (const g of guards) {
    if (!g.active || g.bypassed || g.entry) continue;
    if (stack.some((e) => !e.closing)) continue;
    const entry: Entry = { seq: 0, kind: 'guard', href: '', closing: false, pushed: false, onBack: () => guardBack(g) };
    g.entry = entry;
    push(entry);
  }
}

/** Where this tab's history can't go back two steps (the page was opened directly, guard on top). */
function cannotGoBackTwo(): boolean {
  const nav = (window as unknown as { navigation?: { currentEntry?: { index?: number } } }).navigation;
  const index = nav?.currentEntry?.index;
  return typeof index === 'number' && index < 2;
}

/**
 * True when the entry `delta` steps away is another document (opened by a reload, a typed address or a link from
 * outside): going there loads that page, and no popstate comes here meanwhile, however slow the server.
 */
function leavesDocument(delta: number): boolean {
  const nav = (window as unknown as { navigation?: { currentEntry?: { index?: number } | null; entries?: () => { sameDocument?: boolean }[] } }).navigation;
  const index = nav?.currentEntry?.index;
  if (typeof index !== 'number' || !nav?.entries) return false;
  return nav.entries()[index + delta]?.sameDocument === false;
}

function guardBack(g: Guard): false {
  void g.ask().then(async (discard) => {
    if (!discard || !g.entry) return;
    g.bypassed = true;
    const entry = g.entry;
    g.entry = null;
    if (!cannotGoBackTwo()) {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      // To another document: the browser loads it (no popstate will say so). Waiting for one would time out on a
      // slow server, and the fallback below would then step a page too far.
      if (leavesDocument(-2)) {
        window.history.go(-2);
        return;
      }
      // From the guard entry (put back): over it and the page, to where Back was going.
      if (await traverse(-2)) return;
      // Nothing that far back after all: still on the guard entry.
      stack.push(entry);
    }
    // The page is the first in this tab: step off the guard only, then the page's own way out (its parent list).
    entry.closing = true;
    if (!stack.includes(entry)) stack.push(entry);
    queueSettle();
    await waitGone(entry);
    g.onNoHistory?.();
  });
  return false;
}

async function handleGone(gone: Entry[]) {
  deciding++;
  try {
    let refused: Entry[] = [];
    for (let i = 0; i < gone.length; i++) {
      const entry = gone[i]!;
      if (entry.closing) continue;
      let result: boolean | void = undefined;
      try {
        result = await entry.onBack?.();
      } catch {
        result = undefined;
      }
      if (result === false) {
        refused = gone.slice(i).filter((e) => !e.closing);
        break;
      }
    }
    // Still open: back on, bottom first, under anything they opened meanwhile (that waited in `deferred`).
    for (const entry of refused.reverse()) rawPush(entry);
    // Closed by Back: focus goes back to what opened the lowest one, not to the page's start (rulebook §5.7).
    const closed = gone.filter((e) => !e.closing && !refused.includes(e));
    const lowest = closed[closed.length - 1];
    if (lowest?.openers?.length) restoreFocus(lowest.openers);
  } finally {
    deciding--;
    flush();
  }
}

function onPopState(e: PopStateEvent) {
  // Back while a press on a link was about to take the layer's entry: the entry is the layer's again, so this Back
  // closes the layer as usual.
  disarm(true);
  const landing = seqOf(e.state);
  currentSeq = landing;
  const gone: Entry[] = [];
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i]!;
    if (entry.pushed && entry.seq > landing) {
      gone.push(entry);
      stack.splice(i, 1);
    }
  }
  for (const g of gone) if (g.address) closedAddresses.set(g.address.param, g.address.id);
  const t = traversals[0];
  // Back on the address under the layers that went (a pop-up's ?sheet= gone, which the router never knew): the router
  // has nothing to do (and nothing waiting must be undone).
  const lowest = gone[gone.length - 1];
  const sameAddress = lowest !== undefined && window.location.href === (lowest.under ?? lowest.href);
  if (t?.own) {
    // Never hidden when it left the page: the router must show where it landed.
    const samePage = window.location.pathname === t.fromPath;
    if (samePage && (t.hide || sameAddress || deferred.length > 0)) e.stopImmediatePropagation();
    t.done(true);
    return;
  }
  if (t) {
    // Other code's history.back(): the router sees it, and later writes wait for it (done below, via flush).
    clearTimeout(t.timer);
    traversals.shift();
  }
  if (sameAddress) e.stopImmediatePropagation();
  if (gone.length > 0) void handleGone(gone);
  else flush();
}

function sameOrigin(a: HTMLAnchorElement): URL | null {
  try {
    const url = new URL(a.href, window.location.href);
    return url.origin === window.location.origin ? url : null;
  } catch {
    return null;
  }
}

const BYPASS = new WeakSet<HTMLAnchorElement>();

/** A link tapped while layers are open or changes are unsaved: ask first, close the layers, then follow it. */
function onClick(e: MouseEvent) {
  // The click the press above was for: the link goes on as usual (its page takes the layer's entry). Any other click
  // (pressed on the link, dragged off and let go: the browser clicks what both have in common) gives the entry back.
  if (armed) disarm((e.target as Element | null)?.closest?.('a[href]') !== armed.a);
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a[href]');
  if (!(a instanceof HTMLAnchorElement)) return;
  if (BYPASS.has(a)) {
    BYPASS.delete(a);
    return;
  }
  if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const url = sameOrigin(a);
  if (!url) return;
  const here = new URL(window.location.href);
  if (url.pathname === here.pathname && url.search === here.search) return;
  const guard = [...guards].find((g) => g.active && !g.bypassed);
  if (!guard && stack.length === 0) return;
  if (!guard && leaveFromOneLayer(url)) return;
  e.preventDefault();
  e.stopPropagation();
  void (async () => {
    if (guard) {
      if (!(await guard.ask())) return;
      for (const g of guards) if (g.active) g.bypassed = true;
    }
    await unwindAll();
    // The step back resolves inside our own popstate listener, before the router's: a navigation started now would
    // be thrown away by the router's "restore" for that step (it replaces any navigation still loading). Wait until
    // every listener has had it.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    follow(a, url);
  })();
}

/**
 * A link to another page tapped in the one layer on top (a menu or sheet item): the new page takes the layer's own
 * history entry (its push becomes a replace), so Back from it lands on the page the layer was opened on. Nothing steps
 * back first, so nothing can race the navigation: a step back the browser reports late (a real iPad, a busy page) used
 * to land after the router had started loading the new page, and the router's "restore" for it threw that away (the
 * tap closed the menu and did nothing). True when handled this way; the click then goes on to the link as usual.
 */
function leaveFromOneLayer(url: URL): Entry | null {
  if (url.pathname === window.location.pathname) return null;
  if (stack.length !== 1 || deferred.length > 0 || blocked()) return null;
  const only = stack[0]!;
  if (only.kind !== 'layer' || only.address || only.closing || !topIsCurrent()) return null;
  // Off the stack: the layer's release() (it closes as the link is followed) then has nothing to step over.
  stack.length = 0;
  replaceOnPush = { pathname: url.pathname, seq: only.seq, until: Date.now() + REPLACE_ON_PUSH_MS };
  return only;
}

/**
 * A press on a link to another page while one layer is open. Many layers close on any press outside them (a rail or
 * tab bar link next to an open menu), which used to step back over the layer before the link's click even arrived;
 * the link then waited for that step, and a slow one landed after it. So the link takes over the layer's entry from
 * the press on (leaveFromOneLayer). No click after all (a scroll, a long press): the entry is the layer's again, and
 * stepped over if the layer closed meanwhile.
 */
let armed: { entry: Entry; a: HTMLAnchorElement; released: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
const ARMED_MS = 1_500;

function disarm(restore: boolean) {
  const a = armed;
  if (!a) return;
  armed = null;
  clearTimeout(a.timer);
  if (!restore) return;
  const swap = replaceOnPush;
  replaceOnPush = null;
  // The router has already written the new page over it: nothing to put back.
  if (!swap || currentSeq !== a.entry.seq || stack.length > 0) return;
  stack.push(a.entry);
  if (a.released) {
    a.entry.closing = true;
    queueSettle();
  }
}

function linkTarget(e: Event): { a: HTMLAnchorElement; url: URL } | null {
  const a = (e.target as Element | null)?.closest?.('a[href]');
  if (!(a instanceof HTMLAnchorElement)) return null;
  if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return null;
  const url = sameOrigin(a);
  return url ? { a, url } : null;
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  disarm(true);
  const link = linkTarget(e);
  if (!link || [...guards].some((g) => g.active && !g.bypassed)) return;
  const entry = leaveFromOneLayer(link.url);
  if (!entry) return;
  armed = { entry, a: link.a, released: false, timer: setTimeout(() => disarm(true), ARMED_MS) };
}

/** The push for a link followed from a layer (leaveFromOneLayer), written over the layer's entry instead. */
let replaceOnPush: { pathname: string; seq: number; until: number } | null = null;
/** How long the router may take to load that page before its push is an ordinary push again. */
const REPLACE_ON_PUSH_MS = 30_000;

/**
 * Follows the link once our entries are off: tapped again, so its own handlers run (a Link's push, a BackLink's
 * step back, a sheet closing itself). Taken out of the page meanwhile: the router opens its address, else the browser.
 */
function follow(a: HTMLAnchorElement, url: URL) {
  if (a.isConnected) {
    BYPASS.add(a);
    a.click();
    return;
  }
  const router = (window as unknown as { next?: { router?: { push?: (href: string) => void } } }).next?.router;
  if (router?.push) router.push(`${url.pathname}${url.search}${url.hash}`);
  else window.location.assign(url.href);
}

/** Steps back over every entry of ours on top of the page (layers and guard), without closing anything. */
function unwindAll(): Promise<void> {
  return new Promise<void>((resolve) => {
    const run = () => {
      for (const g of guards) g.entry = null;
      const pushed = stack.filter((s) => s.pushed).length;
      if (pushed === 0 || !topIsCurrent()) {
        stack.length = 0;
        resolve();
        return;
      }
      // Marked closed, so nothing is asked; the layers themselves go when the page changes.
      for (const s of stack) s.closing = true;
      void traverse(-pushed, { hide: true, own: true }).then(() => resolve());
    };
    if (blocked()) deferred.push(run);
    else run();
  });
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  // Reloading after a deploy (or the Reload button): the page's draft is kept and comes back, nothing to ask.
  if (reloadingForDeploy()) return;
  if (![...guards].some((g) => g.active && !g.bypassed)) return;
  e.preventDefault();
  // Older browsers need returnValue set to show the prompt.
  e.returnValue = '';
}

let installed = false;

/** Hooks into history once, in the browser. Safe to call often. */
export function installHistoryLayers() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const h = window.history;
  // Kept to call with `h` (whatever wrapped them before: Next.js's patch, if it got here first).
  /* eslint-disable @typescript-eslint/unbound-method */
  const innerPush = h.pushState;
  const innerReplace = h.replaceState;
  const innerBack = h.back;
  /* eslint-enable @typescript-eslint/unbound-method */
  currentSeq = seqOf(h.state);

  h.pushState = function pushState(data: unknown, unused: string, url?: string | URL | null) {
    if (writing) return innerPush.call(h, data, unused, url);
    for (const fn of beforePush) fn();
    settle();
    const target = url != null ? new URL(String(url), window.location.href) : new URL(window.location.href);
    const run = () => {
      if (pendingPushPath === target.pathname) pendingPushPath = null;
      const base = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      const swap = replaceOnPush;
      if (swap && (Date.now() > swap.until || target.pathname === swap.pathname)) replaceOnPush = null;
      if (swap && Date.now() <= swap.until && target.pathname === swap.pathname && currentSeq === swap.seq && stack.length === 0) {
        // The page a link in a layer opened: it takes the layer's entry (see leaveFromOneLayer).
        const seq = nextSeq();
        innerReplace.call(h, { ...base, [SEQ]: seq }, unused, url);
        currentSeq = seq;
        return;
      }
      const ours = stack.filter((s) => s.pushed);
      if (ours.length > 0 && topIsCurrent()) {
        // Code navigating (router.push) with layers or the guard on top: write the new entry on the page's own,
        // not above them, or Back would land on their dead entries.
        const leaving = target.pathname !== window.location.pathname;
        if (leaving) for (const g of guards) if (g.active) g.bypassed = true;
        const pushHere = () => {
          const seq = nextSeq();
          innerPush.call(h, { ...base, [SEQ]: seq }, unused, url);
          currentSeq = seq;
        };
        void rewriteUnder(ours, pushHere, {
          keep: !leaving,
          stuck: () => {
            pushHere();
            stack.length = 0;
            for (const g of guards) g.entry = null;
          },
        });
        return;
      }
      const seq = nextSeq();
      innerPush.call(h, { ...base, [SEQ]: seq }, unused, url);
      currentSeq = seq;
      // A new page entry: anything of ours left in the stack is under it now.
      stack.length = 0;
      for (const g of guards) g.entry = null;
    };
    if (blocked()) {
      pendingPushPath = target.pathname;
      deferred.push(run);
    } else run();
  } as History['pushState'];

  h.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    if (writing) return innerReplace.call(h, data, unused, url);
    settle();
    // The page it was asked for: a push waiting its turn is where the router already is.
    const fromPath = pendingPushPath ?? window.location.pathname;
    const run = () => {
      // Asked on a page the tab has since left (a Back raced it): it belongs to that page, not this one.
      if (window.location.pathname !== fromPath) return;
      url = withOpen(withoutClosed(url));
      const base = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      const cur = h.state && typeof h.state === 'object' ? (h.state as Record<string, unknown>) : {};
      // Keep the entry's number whatever the caller passed (often null).
      const next: Record<string, unknown> = { ...base, [SEQ]: typeof cur[SEQ] === 'number' ? cur[SEQ] : nextSeq() };
      const target = url != null ? new URL(String(url), window.location.href).href : window.location.href;
      const ours = stack.filter((s) => s.pushed);
      // The same address in another order (Next's canonical URL against ours, ?sheet= last): nothing to move under.
      if (sameHref(target, window.location.href)) url = window.location.href;
      else if (ours.length > 0 && topIsCurrent()) {
        // The page changed its own address (a search, a tab, a save) while layers or the guard are on top: write it
        // on the page's entry, then put ours back on top of it. Also under a pop-up in the address: written on its
        // entry only, Back (hidden from the router, which has the new address) would land on the old one.
        // A different page (router.replace after a delete): the layers don't come back on top of it.
        const leaving = new URL(target).pathname !== window.location.pathname;
        if (leaving) for (const g of guards) if (g.active) g.bypassed = true;
        const pageUrl = withoutOpen(url);
        void rewriteUnder(
          ours,
          () => {
            const c = h.state && typeof h.state === 'object' ? (h.state as Record<string, unknown>) : {};
            innerReplace.call(h, { ...base, [SEQ]: typeof c[SEQ] === 'number' ? c[SEQ] : nextSeq() }, unused, pageUrl);
            currentSeq = seqOf(h.state);
          },
          { keep: !leaving, stuck: () => innerReplace.call(h, next, unused, url) },
        );
        return;
      }
      innerReplace.call(h, next, unused, url);
      currentSeq = next[SEQ] as number;
    };
    if (blocked()) deferred.push(run);
    else run();
  } as History['replaceState'];

  // Other code's own steps back (Next's router.back()): they wait their turn like ours, and later writes wait for them.
  h.back = function back() {
    settle();
    const run = () => {
      const done = () => {
        const i = traversals.findIndex((t) => t.done === done);
        if (i >= 0) {
          clearTimeout(traversals[i]!.timer);
          traversals.splice(i, 1);
        }
        flush();
      };
      traversals.push({ own: false, hide: false, fromPath: window.location.pathname, done, timer: setTimeout(done, TRAVERSAL_TIMEOUT_MS) });
      innerBack.call(h);
    };
    if (blocked()) deferred.push(run);
    else run();
  };

  window.addEventListener('popstate', onPopState, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointercancel', () => disarm(true), true);
  document.addEventListener('click', onClick, true);
  window.addEventListener('beforeunload', onBeforeUnload);
}

/**
 * Steps back to the page's entry (hidden from the router), applies `apply` there, then pushes `entries` again on top
 * (same layers, new address), unless `keep` is false (the page is being left). A step the browser never reports (out of
 * range) leaves everything where it was: the entries go back on the stack (nothing is pushed twice) and `stuck` writes
 * on the current entry instead.
 */
async function rewriteUnder(
  entries: Entry[],
  apply: () => void,
  { keep = true, stuck }: { keep?: boolean; stuck: () => void },
) {
  const again = keep ? entries.filter((e) => !e.closing) : [];
  const guarded = new Map([...guards].map((g) => [g, g.entry] as const));
  for (const e of entries) {
    const i = stack.indexOf(e);
    if (i >= 0) stack.splice(i, 1);
  }
  if (!keep) for (const g of guards) g.entry = null;
  await traverse(-entries.length, {
    hide: true,
    own: true,
    then: (arrived) => {
      if (!arrived) {
        for (const e of entries) if (!stack.includes(e)) stack.push(e);
        for (const [g, entry] of guarded) g.entry = entry;
        stuck();
        return;
      }
      apply();
      for (const e of again) {
        // A guard whose page is saved and leaving stays off.
        if (e.kind === 'guard') {
          const g = [...guards].find((x) => x.entry === e);
          if (!g || !g.active || g.bypassed) {
            if (g) g.entry = null;
            continue;
          }
        }
        // Closed while it was off (release() during the step back): it stays off.
        if (e.closing) continue;
        rawPush(e);
      }
    },
  });
}

/**
 * Pushes a history entry for a layer that just opened. `onBack` runs when Back goes past it: close the layer, or
 * return false to stay open (it is pushed again). Call `release()` when it closes any other way.
 */
export function pushLayer(onBack: () => BackResult, options: { address?: { param: string; id: string } } = {}): LayerHandle {
  installHistoryLayers();
  const entry: Entry = { seq: 0, kind: 'layer', href: '', closing: false, pushed: false, onBack, openers: currentOpeners() };
  if (options.address) entry.address = options.address;
  push(entry);
  return {
    release: () => {
      if (!stack.includes(entry)) {
        if (armed?.entry === entry) armed.released = true;
        // Taken off for a moment by rewriteUnder: it isn't put back, and a router write still carrying its ?sheet=
        // (replaceParam builds on the address) drops it.
        entry.closing = true;
        if (entry.pushed && entry.address) closedAddresses.set(entry.address.param, entry.address.id);
        return Promise.resolve();
      }
      entry.closing = true;
      queueSettle();
      return waitGone(entry);
    },
  };
}

/**
 * What a layer opening now should hand focus back to: the focused element, then the openers of the layer on top (a
 * menu that is closing as its item opens this pop-up: focus then goes back to the menu's ⋯ button).
 */
function currentOpeners(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  const out: HTMLElement[] = [];
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) out.push(active);
  for (const el of stack[stack.length - 1]?.openers ?? []) if (!out.includes(el)) out.push(el);
  return out.slice(0, 4);
}

/** Focus was lost (on the page's body, or on something hidden or removed). */
function focusLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected || (active instanceof HTMLElement && active.getClientRects().length === 0);
}

/**
 * After Back closed a layer: once React has taken it away, focus goes to the first opener still on screen, unless
 * something already took focus (the layer's own code, or the next pop-up).
 */
function restoreFocus(openers: HTMLElement[]) {
  const run = () => {
    if (!focusLost()) return;
    // On a touch screen a text field would pop the keyboard back up (iOS swipe-back): skip those, as showDialog does.
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const target = openers.find(
      (el) =>
        el.isConnected &&
        el.getClientRects().length > 0 &&
        !el.closest('[inert], dialog:not([open])') &&
        !(touch && el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])')),
    );
    target?.focus({ preventScroll: true });
  };
  setTimeout(run, 0);
  // A pop-up that closes a render later (React state, a close animation).
  setTimeout(run, 150);
}

/** Resolves once `entry` has left the stack (stepped over, or buried by a navigation); at worst after a timeout. */
function waitGone(entry: Entry): Promise<void> {
  return new Promise<void>((resolve) => {
    const giveUp = setTimeout(resolve, OWN_TRAVERSAL_TIMEOUT_MS + 100);
    const check = () => {
      if (stack.includes(entry)) setTimeout(check, 10);
      else {
        clearTimeout(giveUp);
        resolve();
      }
    };
    setTimeout(check, 0);
  });
}

/**
 * Registers a page's unsaved changes. While `active`, Back from the page asks (`ask`) before leaving, links ask
 * before following, and closing the tab warns.
 */
export function addLeaveGuard(ask: () => Promise<boolean>, onNoHistory?: () => void) {
  installHistoryLayers();
  const g: Guard = { active: false, ask, entry: null, bypassed: false };
  if (onNoHistory) g.onNoHistory = onNoHistory;
  guards.add(g);
  return {
    setActive(active: boolean) {
      if (g.active === active) return;
      g.active = active;
      if (active) {
        g.bypassed = false;
        ensureGuards();
      } else {
        void dropGuardEntry(g);
      }
    },
    /** Leaving on purpose (after a save, or a confirmed Discard): take the guard entry off first. */
    release(): Promise<void> {
      g.bypassed = true;
      return dropGuardEntry(g);
    },
    remove() {
      void dropGuardEntry(g);
      guards.delete(g);
    },
  };
}

/**
 * For code that leaves the page (router.push) from a component that doesn't own the page's unsaved guard, such as a
 * pop-up in the page header while the builder below has unsaved edits: asks "Discard changes?" when a guard is active
 * and, on Discard, takes the guard off (like UnsavedGuard.confirm() then release()). True when it is fine to leave.
 */
export async function confirmLeavePage(): Promise<boolean> {
  const active = [...guards].filter((g) => g.active && !g.bypassed);
  if (active.length === 0) return true;
  if (!(await active[0]!.ask())) return false;
  for (const g of active) g.bypassed = true;
  await Promise.all(active.map((g) => dropGuardEntry(g)));
  return true;
}

function dropGuardEntry(g: Guard): Promise<void> {
  const entry = g.entry;
  g.entry = null;
  if (!entry || !stack.includes(entry)) return Promise.resolve();
  entry.closing = true;
  queueSettle();
  return waitGone(entry);
}

/** For tests: forget everything (history itself is left as it is). */
export function resetHistoryLayersForTests() {
  stack.length = 0;
  replaceOnPush = null;
  if (armed) clearTimeout(armed.timer);
  armed = null;
  closedAddresses.clear();
  pendingPushPath = null;
  for (const t of traversals) clearTimeout(t.timer);
  traversals.length = 0;
  deferred = [];
  deciding = 0;
  guards.clear();
  settlingSince = 0;
  currentSeq = seqOf(window.history.state);
}

/**
 * A layer has closed but its step back hasn't landed yet (or a write waits behind one). Until it lands, the router
 * still holds the old address (`?sheet=` of a pop-up already gone): a router.refresh() now renders that address and,
 * when it arrives after the step, Next reloads the whole page to it (the next pop-up vanishes mid-use). Seen on slow
 * machines, where the step takes a few hundred ms. Code that refreshes on its own (LiveRefresh) waits for this.
 */
export function historySettling(now = Date.now()): boolean {
  // A closed layer on top is stepped over in a microtask (settle): count it from the moment it closed.
  const settling = blocked() || deferred.length > 0 || stack[stack.length - 1]?.closing === true;
  if (!settling) {
    settlingSince = 0;
    return false;
  }
  if (settlingSince === 0) settlingSince = now;
  // Something stuck (a step the browser never reports): stop holding refreshes back after a while.
  return now - settlingSince < SETTLING_MAX_MS;
}

/** Whether Back would close a layer of ours (tests and the page's own checks). */
export function openLayerCount(): number {
  return stack.filter((e) => e.kind !== 'guard' && !e.closing).length;
}

if (typeof window !== 'undefined') installHistoryLayers();
