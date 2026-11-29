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
 */
export const routerFollowsHistory = (h: Pick<History, 'replaceState'> = window.history) =>
  !/\{\s*\[native code\]\s*\}/.test(Function.prototype.toString.call(h.replaceState));
/** How often, and how long at most, a write waits for the router (after that it writes anyway). */
const ROUTER_WAIT_STEP_MS = 16;
const ROUTER_WAIT_MAX_MS = 2_000;

/**
 * Writes one address value without a new history entry. The state passed is null on purpose: Next copies its own
 * history state over, and only then tells useSearchParams (passing Next's state back in skips that). Right after a
 * load it waits (briefly) until Next's router is listening, so the screen always follows.
 */
export function replaceParam(name: string, value: string, fallback: string): void {
  writeWhenRouterListens(name, value, fallback, window.location.pathname, 0);
}

function writeWhenRouterListens(name: string, value: string, fallback: string, path: string, waitedMs: number): void {
  // Gone to another page meanwhile: the choice was for the one left.
  if (window.location.pathname !== path) return;
  if (!routerFollowsHistory() && waitedMs < ROUTER_WAIT_MAX_MS) {
    setTimeout(() => writeWhenRouterListens(name, value, fallback, path, waitedMs + ROUTER_WAIT_STEP_MS), ROUTER_WAIT_STEP_MS);
    return;
  }
  const next = withParam(window.location.href, name, value, fallback);
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, '', next);
  }
  rememberUrl();
}

/** One choice of a fixed set, read from and written to `?name=`. */
export function useUrlChoice<T extends string>(name: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const params = useSearchParams();
  const value = pickParam(params.get(name), allowed, fallback);
  const set = useCallback((v: T) => replaceParam(name, v, fallback), [name, fallback]);
  return [value, set];
}
