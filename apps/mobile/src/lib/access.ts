// Coach billing step 4: is this client paused by their coach? (public.my_access(), 20261130600000_billing_client_lock.sql)
// A paused client is locked out (spec §5): the app shows only the paused screen (components/paused-gate.tsx). Pure, so
// it's unit-tested; use-access.ts reads it at launch and on every return to the foreground.
// The server only says 'paused' once app_config.billing_lock_min_build is reached, i.e. once every phone in use has
// this screen. A failed or slow read never locks anyone out: it keeps the last answer (this phone's stored one, else
// active). Until that stored answer has been read (a local read, no network) the state is 'checking'.

export type AccessStatus = 'active' | 'paused' | 'none';
/** What the gate shows: 'checking' until this phone's stored answer has been read (PausedGate covers the app). */
export type AccessView = AccessStatus | 'checking';

/** The stored answer is a local read; if it ever hangs, carry on as 'active' (as before 'checking' existed). */
export const STORED_ACCESS_TIMEOUT_MS = 1000;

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
export function nextAccess(previous: AccessView, read: AccessStatus | null): AccessView {
  return read ?? previous;
}

/**
 * The last answer is kept on the phone (`caltracker.access.<userId>`, forgotten on Sign out like every account key), so
 * a paused client opening the app offline or before my_access answers sees the paused screen, not the app.
 */
export const accessKey = (userId: string) => `caltracker.access.${userId}`;

/** A stored answer, or 'active' when there is none or it can't be read. */
export function parseStoredAccess(value: string | null): AccessStatus {
  return value === 'paused' || value === 'none' ? value : 'active';
}

// Any refused write tells the screen at once (a save, a message, a meal or a form answer refused with client_paused):
// the server has said this account is paused, so the paused screen shows without waiting for the next check.
const listeners = new Set<() => void>();

/** Called by the send code when the server refuses with client_paused. */
export function reportPausedRefusal(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // a listener's failure never stops a send
    }
  }
}

/** Subscribes to reportPausedRefusal; returns the unsubscribe. */
export function onPausedRefusal(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * True for the server's client_paused refusal: PT429 with message or hint client_paused, or a Storage refusal (an
 * upload or download of a paused client), which carries only the database's message text.
 */
export function isPausedRefusal(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const { code, message, hint } = e as { code?: unknown; message?: unknown; hint?: unknown };
  if (code === 'PT429' && (message === 'client_paused' || hint === 'client_paused')) return true;
  return typeof message === 'string' && /\bclient_paused\b/.test(message);
}

/** The paused screen's words (no prices, plans or upgrade wording: Apple). */
export const PAUSED_COPY = {
  headline: 'Your account is paused',
  body: 'Your coach has paused your account. Please contact your coach to continue.',
  note: 'Your history is kept. Everything will be back when your coach makes your account active again.',
  check: 'Check again',
  signOut: 'Sign out',
  deleteAccount: 'Delete account',
  photosTitle: 'Your progress photos',
  photosBody: 'You can still turn them off and delete them while your account is paused.',
  photosTurnOff: 'Turn off and delete my photos',
  photosConfirmTitle: 'Turn off progress photos?',
  photosConfirmBody: 'All your progress photos are deleted, for you and your coach. This can’t be undone.',
  photosConfirmGo: 'Turn off and delete all',
  photosDone: 'Your progress photos are off and deleted.',
  photosLeftover: 'Your progress photos are off and deleted. Some files couldn’t be removed from storage yet (no signal?). They’ll be removed the next time you open Progress photos, once your account is active again.',
} as const;
