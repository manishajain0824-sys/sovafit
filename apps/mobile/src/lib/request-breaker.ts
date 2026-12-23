// Circuit breaker for READS (incident 15 Dec 2026: a phone kept sending 5 requests at a time into a server answering 504).
// After `threshold` failures within `windowMs` all reads are held for 30 s, then 60, then 120 (with jitter), one probe read
// goes through when a hold ends, and one success closes the breaker. Writes are never held (they use the outbox).
// Pure, clock and random injectable.

import type { RequestKind } from './request-limiter';

export interface BreakerOptions {
  now?: () => number;
  random?: () => number;
  threshold?: number;
  windowMs?: number;
  holdsMs?: number[];
}

export type BreakerDecision = 'allow' | 'probe' | 'hold';

export function createBreaker({
  now = Date.now,
  random = Math.random,
  threshold = 3,
  windowMs = 30_000,
  holdsMs = [30_000, 60_000, 120_000],
}: BreakerOptions = {}) {
  let failures: number[] = [];
  let level = 0; // next hold index
  let heldUntil = 0; // 0 = closed
  let probing = false;

  const open = () => {
    const base = holdsMs[Math.min(level, holdsMs.length - 1)];
    level++;
    heldUntil = now() + Math.round(base * (1 + 0.25 * random()));
    probing = false;
    failures = [];
  };

  return {
    /** Ask before starting a read. 'probe' means this one read tests whether the server is back. */
    check(): BreakerDecision {
      if (heldUntil === 0) return 'allow';
      if (now() < heldUntil) return 'hold';
      if (probing) return 'hold';
      probing = true;
      return 'probe';
    },
    failure() {
      if (heldUntil !== 0) {
        // Only a failed probe reopens (with the next, longer hold); stragglers that were already in flight do not.
        if (probing) open();
        return;
      }
      const t = now();
      failures = failures.filter((f) => t - f < windowMs);
      failures.push(t);
      if (failures.length >= threshold) open();
    },
    success() {
      failures = [];
      level = 0;
      heldUntil = 0;
      probing = false;
    },
    /** The probe ended without telling us anything (the caller cancelled it): let the next read probe instead. */
    releaseProbe() {
      probing = false;
    },
    isOpen: () => heldUntil !== 0,
  };
}

/** A 504 or 503 answer (PGRST003 comes as one of them) means the server is struggling, not that one request is bad. */
export const isServerBusyStatus = (status: number): boolean => status === 504 || status === 503;

const READ_RPC = /^(get_(?!or_)|my_|search_|preview_|recent_|last_|progression_|group_unread_counts$|group_member_profiles$|birth_dates$|profile_sexes$|swap_alternates$|workout_log_logger$)/;

/** Reads can be held, dropped or reordered; anything that changes data (and any rpc not known to be a read) is a write. */
export function requestKind(method: string | undefined, url: string): RequestKind {
  const m = (method ?? 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return 'read';
  const rpc = /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(url)?.[1];
  return m === 'POST' && rpc && READ_RPC.test(rpc) ? 'read' : 'write';
}

/** Auth gets its own lane: a token refresh must never wait behind the read queue. */
export const isAuthUrl = (url: string): boolean => /\/auth\/v1\//.test(url);

/** Value for x-client-info: the OTA update id when one is running, else the app version of the installed build. */
export function buildId({
  updateId,
  appVersion,
  buildNumber,
}: {
  updateId?: string | null;
  appVersion?: string | null;
  buildNumber?: string | null;
}): string {
  if (updateId) return `caltracker-ota/${updateId}`;
  return `caltracker-app/${appVersion ?? 'unknown'}${buildNumber ? `+${buildNumber}` : ''}`;
}

/** The USDA food search edge function: it never trips, and is never held by, the app-wide brake. */
export const isFoodSearchUrl = (url: string): boolean => /\/functions\/v1\/food-search(\?|\/|$)/.test(url);
