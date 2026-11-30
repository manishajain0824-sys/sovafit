// Coach billing step 4: is this client paused by their coach? (public.my_access(), 20261130400000_billing_client_lock.sql)
// A paused client is locked out (spec §5): the app shows only the paused screen (components/paused-gate.tsx). Pure, so
// it's unit-tested; use-access.ts reads it at launch and on every return to the foreground.
// The server only says 'paused' once app_config.billing_lock_min_build is reached, i.e. once every phone in use has
// this screen. A failed or slow read never locks anyone out: it keeps the last answer (active to begin with).

export type AccessStatus = 'active' | 'paused' | 'none';

export type AccessSource = { read: () => PromiseLike<{ data: unknown; error: unknown }> };

export const ACCESS_TIMEOUT_MS = 8000;

/** The status, or null when it can't be read (offline, error, timeout, unexpected shape). Never throws. */
export async function fetchAccess(source: AccessSource, timeoutMs = ACCESS_TIMEOUT_MS): Promise<AccessStatus | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const read = (async (): Promise<AccessStatus | null> => {
    const { data, error } = await source.read();
    if (error || typeof data !== 'object' || data === null) return null;
    const status = (data as Record<string, unknown>).status;
    return status === 'active' || status === 'paused' || status === 'none' ? status : null;
  })().catch(() => null);
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The next status to show: a failed read (null) keeps the previous one. */
export function nextAccess(previous: AccessStatus, read: AccessStatus | null): AccessStatus {
  return read ?? previous;
}

/** The paused screen's words (no prices, plans or upgrade wording: Apple). */
export const PAUSED_COPY = {
  headline: 'Your account is paused',
  body: 'Your coach has paused your account. Please contact your coach to continue.',
  note: 'Nothing is deleted. Everything will be here when your coach makes your account active again.',
  check: 'Check again',
  signOut: 'Sign out',
} as const;
