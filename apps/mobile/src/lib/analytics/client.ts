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

/**
 * The only door to PostHog in the phone app (ESLint blocks importing posthog-react-native anywhere else).
 * With no key configured (tests, local) every call is a no-op, and nothing here ever throws.
 */

let client: PostHog | null = null;
let identifiedAs: string | null = null;
/**
 * "Share anonymous usage statistics" (Profile; public.privacy_prefs, see ../usage-sharing.ts). Off: PostHog is opted
 * out (the SDK keeps that on the phone across launches, so nothing goes out at the next start either) and nothing
 * below sends anything.
 */
let sharing = true;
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
      // Our guard works on the fields it names; the SDK's own event type carries more, passed through untouched.
      before_send: (event) => beforeSend(event as unknown as OutgoingEvent) as unknown as typeof event,
    });
  } catch {
    client = null;
  }
  return client;
}

/** Whether the signed-in person shares usage statistics. Off stops PostHog at once; on starts it again. */
export function setUsageSharing(on: boolean): void {
  sharing = on;
  if (!on) tracker.clear();
  const ph = getAnalyticsClient();
  if (!ph) return;
  try {
    if (!on && !ph.optedOut) void ph.optOut().catch(() => undefined);
    if (on && ph.optedOut) void ph.optIn().catch(() => undefined);
  } catch {
    // ignore
  }
  if (!on) identifiedAs = null;
  else if (lastPerson) identifyPerson(lastPerson);
}

export function track(event: EventName, props?: Record<string, unknown>): void {
  if (!sharing) return;
  const ph = getAnalyticsClient();
  if (!ph) return;
  try {
    ph.capture(event, sanitize(event, props));
  } catch {
    // Analytics must never break the app.
  }
}

let current = '';

/** The scrubbed name of the screen on show (for events raised outside a screen, like slow loads). */
export function currentScreen(): string {
  return current;
}

export function screen(name: string): void {
  current = name;
  if (!sharing) return;
  const ph = getAnalyticsClient();
  if (!ph) return;
  try {
    void ph.screen(name).catch(() => undefined);
  } catch {
    // ignore
  }
}

export function identifyPerson(person: AnalyticsPerson): void {
  lastPerson = person;
  const ph = getAnalyticsClient();
  // Again when the coach workspace arrives (it loads after the session), so the person gets it.
  const key = `${person.id}:${person.workspaceId ?? ''}`;
  if (!ph || !sharing || identifiedAs === key) return;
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

const tracker = new TaskTracker((event, props) => track(event, props));

export function getTaskTracker(): TaskTracker {
  return tracker;
}

/** Sign-out: forget the person and drop any open tasks so the next user on this phone starts clean. */
export function resetAnalytics(): void {
  tracker.clear();
  identifiedAs = null;
  lastPerson = null;
  // The next person's own switch is applied when they sign in (reset also clears the SDK's opt-out).
  sharing = true;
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
