'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { rememberUrl } from './history-back';

// Screen choices (a filter chip, a sort, a picked day, a chart range) kept in the address, so Back, a reload or a
// shared link comes back to the same view. Written with history.replaceState: a change of view is not a step of its
// own, so Back still leaves the page in one go. Next's router follows replaceState, so useSearchParams sees it.

/** The address's value when it is one of `allowed`, else `fallback` (missing, or an old or hand-edited link). */
export function pickParam<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  return raw !== null && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

/** `href` with `name` set to `value` (left out when it is the default), as a path + query + hash. */
export function withParam(href: string, name: string, value: string, fallback: string): string {
  const url = new URL(href);
  if (value === fallback) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Next's router follows `history.replaceState` only once it has wrapped it, in an effect that runs after the page has
 * hydrated. A tap in the moment between (the control already works, the wrapper isn't there yet) would change the
 * address behind the router's back: the screen wouldn't follow, the router's next refresh would put the old address
 * back, and picking the same choice again would do nothing (the address already says so). Seen on slow machines.
 *
 * Whether the router heard a write is told by the write itself: Next's wrapper copies its own history state (`__NA`)
 * into the object passed. Other wrappers (lib/history-layers, analytics) don't, so this works whatever else wraps it.
 * Until the router hears it, the write is said again (same address) every 50 ms, for at most 2 s (40 writes: Safari
 * refuses replaceState after about 100 calls in 30 s, and any refusal stops the repeats).
 */
const ROUTER_WAIT_STEP_MS = 50;
const ROUTER_WAIT_MAX_MS = 2_000;

/** The latest write per address value: a newer choice stops an older one still waiting for the router. */
const latestWrite = new Map<string, number>();
/** The repeat still waiting per address value, so a newer choice cancels it. */
const repeats = new Map<string, ReturnType<typeof setTimeout>>();
let writes = 0;

/**
 * Writes one address value without a new history entry. The state passed is a fresh empty object on purpose: Next
 * copies its own history state over, and only then tells useSearchParams (passing Next's state back in skips that).
 * Right after a load it repeats the write until Next's router has heard it, so the screen always follows.
 */
export function replaceParam(name: string, value: string, fallback: string): void {
  const id = ++writes;
  latestWrite.set(name, id);
  clearTimeout(repeats.get(name));
  repeats.delete(name);
  writeUntilHeard(name, value, fallback, window.location.pathname, id, 0);
}

function writeUntilHeard(name: string, value: string, fallback: string, path: string, id: number, waitedMs: number): void {
  repeats.delete(name);
  // Gone to another page meanwhile (the choice was for the one left), or a newer choice took over.
  if (window.location.pathname !== path || latestWrite.get(name) !== id) return;
  const next = withParam(window.location.href, name, value, fallback);
  // Already the address, and not a repeat for the router: nothing to write.
  if (waitedMs === 0 && next === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    rememberUrl();
    return;
  }
  const state: Record<string, unknown> = {};
  try {
    window.history.replaceState(state, '', next);
  } catch {
    // The browser refused (Safari's limit on history writes): leave the address as it is, and stop.
    return;
  }
  rememberUrl();
  if (state.__NA !== true && waitedMs < ROUTER_WAIT_MAX_MS) {
    repeats.set(name, setTimeout(() => writeUntilHeard(name, value, fallback, path, id, waitedMs + ROUTER_WAIT_STEP_MS), ROUTER_WAIT_STEP_MS));
  }
}

/** One choice of a fixed set, read from and written to `?name=`. */
export function useUrlChoice<T extends string>(name: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const params = useSearchParams();
  const value = pickParam(params.get(name), allowed, fallback);
  const set = useCallback((v: T) => replaceParam(name, v, fallback), [name, fallback]);
  return [value, set];
}
