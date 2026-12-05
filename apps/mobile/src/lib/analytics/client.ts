import PostHog from 'posthog-react-native';
import {
  LEGACY_PERSON_PROPS,
  TaskTracker,
  beforeSend,
  isInternalEmailHash,
  isQuickUndo,
  parseInternalEmailHashes,
  sanitize,
  type EventName,
  type OutgoingEvent,
} from '@caltracker/shared';
import { FindTodayGate } from './route-tasks';

/**
 * The only door to PostHog in the phone app (ESLint blocks importing posthog-react-native anywhere else).
 * With no key configured (tests, local) every call is a no-op, and nothing here ever throws.
 */

let client: PostHog | null = null;
let identifiedAs: string | null = null;
/**
 * "Share anonymous usage statistics" (Profile; public.privacy_prefs, see ../usage-sharing.ts).
 * - null: waiting for the signed-in person's answer (every launch and sign-in, until it is read): nothing leaves the
 *   phone; our own events wait in a short queue and the SDK's own (taps, app lifecycle) are dropped.
 * - false: PostHog is opted out (kept by the SDK across launches) and nothing is sent.
 * - true: as before. Also when nobody is signed in (no account to ask).
 */
let sharing: boolean | null = null;
/** Our events raised while waiting for the answer: sent once it is "on", dropped when "off". */
const waiting: (() => void)[] = [];
const MAX_WAITING = 50;
/** The signed-in person, kept so switching sharing back on names them again. */
let lastPerson: AnalyticsPerson | null = null;

/** Who is signed in. Only the id and workspace id reach PostHog; the email is read here just for the internal flag. */
export interface AnalyticsPerson {
  id: string;
  email: string;
  workspaceId: string | null;
}

// Owner/test accounts hidden from reports: SHA-256 hashes of the lower-cased addresses (comma separated, set at build
// time; unset means nobody). Everything EXPO_PUBLIC_ ships inside the app, so the addresses themselves never do.
const INTERNAL_HASHES = parseInternalEmailHashes(
  process.env.EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES as string | undefined,
);

export function getAnalyticsClient(): PostHog | null {
  if (client) return client;
  // Expo's process.env typing is loose (any); access must stay static for inlining.
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY as string | undefined;
  const host = process.env.EXPO_PUBLIC_POSTHOG_HOST as string | undefined;
  if (!key) return null;
  try {
    client = new PostHog(key, {
      host: host || 'https://us.i.posthog.com',
      personProfiles: 'identified_only',
      captureAppLifecycleEvents: true,
      enableSessionReplay: false,
      // The SDK's own exception capture copies the error message (it can quote a name or a message): errors go
      // through src/lib/error-reporting.ts instead, and before-send drops any exception not built there.
      errorTracking: { autocapture: { uncaughtExceptions: false, unhandledRejections: false, console: false } },
      // Our guard works on the fields it names; the SDK's own event type carries more, passed through untouched.
      // Nothing at all leaves before the person's answer is known, or after they switched sharing off.
      before_send: (event) =>
        sharing === true && event ? (beforeSend(event as unknown as OutgoingEvent) as unknown as typeof event) : null,
    });
  } catch {
    client = null;
  }
  return client;
}

/** A new person signed in (or the app started): hold everything until their answer is applied. */
export function holdUsageSharing(): void {
  sharing = null;
}

/** The person's answer: off stops PostHog at once; on starts it, names them and sends what waited. */
export function setUsageSharing(on: boolean): void {
  sharing = on;
  const queued = waiting.splice(0);
  if (!on) {
    tracker.clear();
    identifiedAs = null;
  }
  const ph = getAnalyticsClient();
  if (!ph) return;
  try {
    if (!on && !ph.optedOut) void ph.optOut().catch(() => undefined);
    if (on && ph.optedOut) void ph.optIn().catch(() => undefined);
  } catch {
    // ignore
  }
  if (!on) return;
  if (lastPerson) identifyPerson(lastPerson);
  for (const send of queued) send();
}

/** Sends now when sharing is on, waits while the answer is unknown, drops when off. */
function whenSharing(send: () => void): void {
  if (sharing === true) send();
  else if (sharing === null && waiting.length < MAX_WAITING) waiting.push(send);
}

export function track(event: EventName, props?: Record<string, unknown>): void {
  whenSharing(() => {
    const ph = getAnalyticsClient();
    if (!ph) return;
    try {
      ph.capture(event, sanitize(event, props));
    } catch {
      // Analytics must never break the app.
    }
  });
}

/**
 * Sends an error report built by buildClientErrorProps (src/lib/error-reporting.ts). Same rules as track: waits for
 * the usage-statistics answer, nothing when it is off.
 */
export function captureErrorEvent(props: Record<string, unknown>): void {
  whenSharing(() => {
    const ph = getAnalyticsClient();
    if (!ph) return;
    try {
      // Built only from strings, numbers, booleans and arrays/objects of them (client-error.ts): valid JSON.
      ph.capture('$exception', props as Parameters<PostHog['capture']>[1]);
    } catch {
      // ignore
    }
  });
}

/** The person switched usage statistics off (unknown or on = false). */
export function usageSharingOff(): boolean {
  return sharing === false;
}

/** Sends what is queued now (before the app closes on a fatal error). Resolves within `ms`, never rejects. */
export async function flushAnalytics(ms: number): Promise<void> {
  const ph = getAnalyticsClient();
  if (!ph || sharing !== true) return;
  try {
    await Promise.race([ph.flush().catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);
  } catch {
    // ignore
  }
}

let current = '';

/** The scrubbed name of the screen on show (for events raised outside a screen, like slow loads). */
export function currentScreen(): string {
  return current;
}

export function screen(name: string): void {
  current = name;
  whenSharing(() => {
    const ph = getAnalyticsClient();
    if (!ph) return;
    try {
      void ph.screen(name).catch(() => undefined);
    } catch {
      // ignore
    }
  });
}

export function identifyPerson(person: AnalyticsPerson): void {
  lastPerson = person;
  const ph = getAnalyticsClient();
  // Again when the coach workspace arrives (it loads after the session), so the person gets it.
  const key = `${person.id}:${person.workspaceId ?? ''}`;
  if (!ph || sharing !== true || identifiedAs === key) return;
  try {
    ph.identify(person.id, {
      role: 'client',
      ...(person.workspaceId ? { workspace_id: person.workspaceId } : {}),
      internal: isInternalEmailHash(person.email, INTERNAL_HASHES),
    });
    // Older builds sent name, email and workspace name: remove them from the PostHog person.
    ph.capture('$set', { $unset: [...LEGACY_PERSON_PROPS] });
    identifiedAs = key;
  } catch {
    // ignore
  }
}

// A workout has its own finish (and discard): a long rest or a call with the app in the background is not giving up.
const tracker = new TaskTracker((event, props) => track(event, props), Date.now, { keepThroughBackground: ['log_workout'] });

export function getTaskTracker(): TaskTracker {
  return tracker;
}

const findToday = new FindTodayGate(() => tracker.start('find_todays_workout'));

/** When "find today's workout" starts: fed app opens (provider), screens (provider) and the workout state (active log). */
export function getFindTodayGate(): FindTodayGate {
  return findToday;
}

/** Sign-out: forget the person and drop any open tasks so the next user on this phone starts clean. */
export function resetAnalytics(): void {
  tracker.clear();
  identifiedAs = null;
  lastPerson = null;
  waiting.length = 0;
  // Who is next (nobody, or another account) is decided by the sign-in watcher (usage-sharing.ts); reset also
  // clears the SDK's opt-out.
  const ph = getAnalyticsClient();
  if (!ph) return;
  try {
    ph.reset();
  } catch {
    // ignore
  }
}

const createdAt = new Map<string, number>();

/** Remember when something was made, so deleting it soon after counts as a quick undo. */
export function markCreated(itemType: string, id: string): void {
  createdAt.set(`${itemType}:${id}`, Date.now());
}

/** Call when something is deleted; reports `quick_undo` if it was made under 30 s ago. */
export function markUndone(itemType: string, id: string): void {
  const at = createdAt.get(`${itemType}:${id}`);
  createdAt.delete(`${itemType}:${id}`);
  if (at !== undefined && isQuickUndo(at, Date.now())) track('quick_undo', { item_type: itemType });
}
