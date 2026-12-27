// Retry pacing for failed loads (incident 15 Dec 2026: relaunches and retries stacked on a struggling server).
// Pure and clock/random-injectable so it is unit tested; screens only wire it in.

/** Automatic reloads of one screen (focus, foreground, join) at most this often. */
export const RELOAD_GAP_MS = 10_000;

export const SERVER_BUSY_PILL = 'Server busy';
export const SERVER_BUSY = 'Server busy, try again in a moment';

export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  random?: () => number;
}

/** attempt 0 -> base, doubling each time, plus up to 25% jitter, never above maxMs (default 2 s .. 60 s). */
export function backoffDelay(attempt: number, { baseMs = 2000, maxMs = 60_000, random = Math.random }: BackoffOptions = {}): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.min(Math.max(0, attempt), 30));
  return Math.min(maxMs, Math.round(exp * (1 + 0.25 * random())));
}

/** Counts failures in a row; `failed()` returns the delay before the next try, `succeeded()` starts over. */
export function createBackoff(opts: BackoffOptions = {}) {
  let attempt = 0;
  return {
    failed: () => backoffDelay(attempt++, opts),
    succeeded: () => {
      attempt = 0;
    },
  };
}

/**
 * One per screen: decides whether an automatic reload (focus, foreground, channel join, relaunch) may run. At most
 * one per `minGapMs`, and after failures none until the backoff has passed. A person's own pull uses `force`.
 */
export function createLoadGate({ minGapMs, backoff, now = Date.now }: { minGapMs: number; backoff?: BackoffOptions; now?: () => number }) {
  const b = createBackoff(backoff);
  let lastStart = -Infinity;
  let blockedUntil = -Infinity;
  return {
    /**
     * `force`: a person's own pull, never blocked. `afterFailureOnly`: a channel join (it means something may have been
     * missed, so the gap since the last read must not hide it); only the failure backoff holds it back.
     */
    allow: ({ force = false, afterFailureOnly = false }: { force?: boolean; afterFailureOnly?: boolean } = {}): boolean =>
      force || (now() >= blockedUntil && (afterFailureOnly || now() - lastStart >= minGapMs)),
    started: () => {
      lastStart = now();
    },
    failed: () => {
      blockedUntil = now() + b.failed();
    },
    succeeded: () => {
      b.succeeded();
      blockedUntil = -Infinity;
    },
    /** How long the wait after a failed read still lasts (0: none). */
    waitMs: (): number => Math.max(0, blockedUntil - now()),
  };
}

/** The server is overloaded or slow (504/503/429, PGRST003 pool timeout, a timeout or aborted request), not unreachable. */
export function isServerBusy(e: unknown): boolean {
  if (e === null || typeof e !== 'object') return false;
  const o = e as { status?: unknown; code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
  if (o.cause !== undefined && o.cause !== e && isServerBusy(o.cause)) return true;
  if (typeof o.status === 'number' && [429, 503, 504].includes(o.status)) return true;
  if (o.code === 'PGRST003') return true;
  if (o.name === 'AbortError') return true;
  const msg = typeof o.message === 'string' ? o.message : '';
  return /PGRST003|timed? ?out|\b504\b/i.test(msg);
}
