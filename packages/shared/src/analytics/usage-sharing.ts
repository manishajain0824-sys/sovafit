import type { ServerErrorInput } from './server-error';

/**
 * "Share anonymous usage statistics" (privacy policy; table public.privacy_prefs, no row = on). The coach website
 * and the iPhone app switch PostHog off for a person who turned it off; server error events ask here first.
 *
 * - 'on'      the person shares (also: no row yet)
 * - 'off'     the person switched it off: nothing about them is sent
 * - 'unknown' the answer could not be read (no token, network, expired session): a server error event may still go,
 *             but without the person's id or session, so it cannot be tied to anyone
 */
export type UsageSharing = 'on' | 'off' | 'unknown';

/** The row as PostgREST returns it for `select=share_usage` (an array of 0 or 1 rows, RLS: the caller's own). */
export function usageSharingFromRows(rows: unknown): UsageSharing {
  if (!Array.isArray(rows)) return 'unknown';
  if (rows.length === 0) return 'on';
  const value: unknown = (rows[0] as { share_usage?: unknown } | null)?.share_usage;
  return value === false ? 'off' : value === true ? 'on' : 'unknown';
}

export type UsageSharingLookup = {
  supabaseUrl: string | undefined;
  /** The publishable (or legacy anon) key. */
  apiKey: string | undefined;
  /** The caller's own access token: RLS returns only their row. */
  accessToken: string | null | undefined;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>;
  timeoutMs?: number;
};

/** `https://x.co//` -> `https://x.co` (a plain loop: no regex backtracking on long input). */
function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end--;
  return url.slice(0, end);
}

/** Reads the caller's switch through PostgREST with their own token. Never throws; anything wrong = 'unknown'. */
export async function fetchUsageSharing(opts: UsageSharingLookup): Promise<UsageSharing> {
  try {
    if (!opts.supabaseUrl || !opts.apiKey || !opts.accessToken) return 'unknown';
    const fetchImpl = opts.fetchImpl ?? ((url: string, init?: RequestInit) => fetch(url, init));
    const res = await fetchImpl(`${withoutTrailingSlashes(opts.supabaseUrl)}/rest/v1/privacy_prefs?select=share_usage&limit=1`, {
      method: 'GET',
      headers: { apikey: opts.apiKey, Authorization: `Bearer ${opts.accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 2000),
    });
    if (!res.ok) return 'unknown';
    return usageSharingFromRows(await res.json());
  } catch {
    return 'unknown';
  }
}

/**
 * What a server error report may carry for this person: null = send nothing (they switched sharing off); 'unknown'
 * = send it without their id or session; 'on' = unchanged.
 */
export function applyUsageSharing(input: ServerErrorInput, sharing: UsageSharing): ServerErrorInput | null {
  if (sharing === 'off') return null;
  if (sharing === 'unknown') return { ...input, distinctId: null, sessionId: null };
  return input;
}
