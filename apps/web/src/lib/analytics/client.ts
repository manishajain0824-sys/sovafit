import posthog from 'posthog-js';
import { LEGACY_PERSON_PROPS, TaskTracker, isQuickUndo, sanitize, type EventName } from '@caltracker/shared';
import { beforeSend, type OutgoingEvent } from '@caltracker/shared';
import { ErrorRateLimiter, buildClientErrorProps, clientErrorKey, scrubUrl, type ClientErrorWhere } from '@caltracker/shared';
import { RECORDING_CONFIG } from './replay-config';

/**
 * The only door to PostHog in the web app (ESLint blocks importing posthog-js anywhere else).
 * With no key configured (tests, CI, local) every call is a no-op, and nothing here ever throws.
 */

let ready = false;
let identifiedAs: string | null = null;
/** A coach page asked for a recording (it may ask before PostHog is initialised: child effects run first). */
let wantReplay = false;
/**
 * "Share anonymous usage statistics" (Profile; public.privacy_prefs). Off: PostHog is never started on this page, or
 * is opted out at once if it already runs, and nothing below sends anything.
 */
let sharing = true;
/** The signed-in coach, kept so switching sharing back on names them again. */
let lastPerson: AnalyticsPerson | null = null;

/** Who is signed in, as PostHog sees them: the internal id only, never a name or an email. */
export interface AnalyticsPerson {
  id: string;
  workspaceId: string;
  /** Owner/test account (worked out on the server from ANALYTICS_INTERNAL_EMAILS), hidden from reports. */
  internal: boolean;
  /** Their "Share anonymous usage statistics" switch (false also when it could not be read). */
  shareUsage: boolean;
}

export function initAnalytics(): void {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (ready || !key || !sharing) return;
  try {
    posthog.init(key, {
      api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
      person_profiles: 'identified_only',
      // Never an IP address (beforeSend also drops it and turns GeoIP off; the project discards client IPs too).
      property_denylist: ['$ip'],
      autocapture: true,
      // PostHog's own exception capture copies the error message (it can quote a client's name or a message), and
      // before-send drops what it makes anyway: errors go through reportClientError below instead.
      capture_exceptions: false,
      mask_all_text: true,
      mask_all_element_attributes: true,
      capture_pageview: 'history_change',
      rageclick: true,
      capture_dead_clicks: true,
      enable_heatmaps: true,
      // Recordings never start on their own: only startReplay() (coach pages, env switch on) starts one.
      disable_session_recording: true,
      ...RECORDING_CONFIG,
      // With recordings switched on only: adds X-POSTHOG-SESSION-ID to requests to our own website (server errors
      // land in the recording). PostHog matches the hostname (no port). Supabase is left out: a custom header would
      // make every call preflight.
      ...(replaySwitchOn() && typeof window !== 'undefined' ? { addTracingHeaders: [window.location.hostname] } : {}),
      // Our guard works on the fields it names; the SDK's own event type carries more, passed through untouched.
      before_send: (event) => (event ? (beforeSend(event as unknown as OutgoingEvent) as unknown as typeof event) : null),
    });
    ready = true;
  } catch {
    ready = false;
  }
  try {
    // Switched off earlier in this browser and back on (maybe on another device): PostHog kept the opt-out.
    if (ready && posthog.has_opted_out_capturing()) posthog.opt_in_capturing({ captureEventName: false });
  } catch {
    // ignore
  }
  if (ready && wantReplay) beginReplay();
}

/** Whether this coach shares usage statistics. Off stops PostHog at once (and it stays off in this browser). */
export function setUsageSharing(on: boolean): void {
  if (on === sharing) return;
  sharing = on;
  if (!on) {
    tracker.clear();
    identifiedAs = null;
    endReplay();
    if (!ready) return;
    try {
      posthog.opt_out_capturing();
    } catch {
      // ignore
    }
    return;
  }
  if (!ready) {
    initAnalytics();
  } else {
    try {
      posthog.opt_in_capturing({ captureEventName: false });
    } catch {
      // ignore
    }
    if (wantReplay) beginReplay();
  }
  if (lastPerson) identifyPerson(lastPerson);
}

/** Build-time switch, off unless set to exactly `on` (tests, CI and local stay off). */
function replaySwitchOn(): boolean {
  return process.env.NEXT_PUBLIC_SESSION_REPLAY === 'on';
}

function beginReplay(): void {
  try {
    // No override argument: PostHog's own settings (the coach-session-replay flag) still decide.
    posthog.startSessionRecording();
  } catch {
    // ignore
  }
}

function endReplay(): void {
  if (!ready) return;
  try {
    posthog.stopSessionRecording();
  } catch {
    // ignore
  }
}

/** Coach pages call this on mount. Starts now if PostHog is ready, otherwise as soon as it is. */
export function startReplay(): void {
  if (!replaySwitchOn() || wantReplay) return;
  wantReplay = true;
  if (ready && sharing) beginReplay();
}

/** Leaving the coach pages. */
export function stopReplay(): void {
  if (!wantReplay) return;
  wantReplay = false;
  endReplay();
}

export function track(event: EventName, props?: Record<string, unknown>): void {
  if (!ready || !sharing) return;
  try {
    posthog.capture(event, sanitize(event, props));
  } catch {
    // Analytics must never break the app.
  }
}

export function identifyPerson(person: AnalyticsPerson): void {
  lastPerson = person;
  if (!ready || !sharing || identifiedAs === person.id) return;
  try {
    posthog.identify(person.id, {
      role: 'coach',
      workspace_id: person.workspaceId,
      internal: person.internal,
    });
    // Older builds sent name, email and workspace name: remove them from the PostHog person.
    posthog.unsetPersonProperties([...LEGACY_PERSON_PROPS]);
    identifiedAs = person.id;
  } catch {
    // ignore
  }
}

/** Sets a person property only the first time (e.g. when someone first reached a milestone). */
export function setOnce(props: Record<string, string>): void {
  if (!ready || !sharing) return;
  try {
    posthog.setPersonProperties(undefined, props);
  } catch {
    // ignore
  }
}

const tracker = new TaskTracker((event, props) => track(event, props));

export function getTaskTracker(): TaskTracker {
  return tracker;
}

/** Sign-out: forget the person and drop any open tasks so the next user starts clean. */
export function resetAnalytics(): void {
  tracker.clear();
  identifiedAs = null;
  lastPerson = null;
  wantReplay = false;
  endReplay();
  if (!ready) return;
  try {
    posthog.reset();
  } catch {
    // ignore
  }
}

const createdAt = new Map<string, number>();

/** Remember when something was made, so deleting it soon after counts as a quick undo. */
export function markCreated(itemType: string, id: string): void {
  createdAt.set(`${itemType}:${id}`, Date.now());
}

/** Call when something is deleted or reverted; reports `quick_undo` if it was made under 30 s ago. */
export function markUndone(itemType: string, id: string): void {
  const at = createdAt.get(`${itemType}:${id}`);
  createdAt.delete(`${itemType}:${id}`);
  if (at !== undefined && isQuickUndo(at, Date.now())) track('quick_undo', { item_type: itemType });
}

let building: string | null = null;

/** The new program whose first workout completes the build_program task. */
export function buildingProgramId(): string | null {
  return building;
}

export function startBuildingProgram(): void {
  building = null;
  tracker.start('build_program');
}

export function setBuildingProgram(id: string): void {
  building = id;
}

/** Completes build_program only when the workout went into the program that was just created. */
export function programWorkoutSaved(programId: string): void {
  if (building !== null && building === programId) {
    tracker.complete('build_program');
    building = null;
  }
}

/** The same error at most once every 10 minutes, at most 10 errors a minute (one broken screen must not flood). */
let errorLimiter = new ErrorRateLimiter();

/** For tests. */
export function resetErrorLimiter(): void {
  errorLimiter = new ErrorRateLimiter();
}

/** "<target>:<commit>" of this deploy (next.config.ts), split into the two tags an error report may carry. */
function buildTags(): { app_env?: string; app_version?: string } {
  const build = process.env.NEXT_PUBLIC_SOVAFIT_BUILD ?? '';
  const [env, sha] = build.split(':');
  return { ...(env ? { app_env: env } : {}), ...(sha ? { app_version: sha.slice(0, 12) } : {}) };
}

/**
 * Reports a crash or unexpected error on the coach website to PostHog error tracking: the error's type, where it was
 * caught, the scrubbed page and the stack (files without query strings), never its message. Only when PostHog runs
 * and the coach shares usage statistics; repeats are rate limited. Never throws.
 */
export function reportClientError(error: unknown, where: Extract<ClientErrorWhere, `page:${string}`>): void {
  if (!ready || !sharing) return;
  try {
    const props = buildClientErrorProps({
      error,
      where,
      screen: typeof window === 'undefined' ? undefined : scrubUrl(window.location.pathname),
      tags: buildTags(),
    });
    if (!props || !errorLimiter.allow(clientErrorKey(props), Date.now())) return;
    posthog.capture('$exception', props);
  } catch {
    // Error reporting must never cause an error.
  }
}
