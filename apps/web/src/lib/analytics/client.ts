import posthog from 'posthog-js';
import { LEGACY_PERSON_PROPS, TaskTracker, isQuickUndo, sanitize, type EventName } from '@caltracker/shared';
import { beforeSend, type OutgoingEvent } from '@caltracker/shared';
import { RECORDING_CONFIG } from './replay-config';

/**
 * The only door to PostHog in the web app (ESLint blocks importing posthog-js anywhere else).
 * With no key configured (tests, CI, local) every call is a no-op, and nothing here ever throws.
 */

let ready = false;
let identifiedAs: string | null = null;
/** A coach page asked for a recording (it may ask before PostHog is initialised: child effects run first). */
let wantReplay = false;

/** Who is signed in, as PostHog sees them: the internal id only, never a name or an email. */
export interface AnalyticsPerson {
  id: string;
  workspaceId: string;
  /** Owner/test account (worked out on the server from ANALYTICS_INTERNAL_EMAILS), hidden from reports. */
  internal: boolean;
}

export function initAnalytics(): void {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (ready || !key) return;
  try {
    posthog.init(key, {
      api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
      person_profiles: 'identified_only',
      autocapture: true,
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
  if (ready && wantReplay) beginReplay();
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
  if (ready) beginReplay();
}

/** Leaving the coach pages. */
export function stopReplay(): void {
  if (!wantReplay) return;
  wantReplay = false;
  endReplay();
}

export function track(event: EventName, props?: Record<string, unknown>): void {
  if (!ready) return;
  try {
    posthog.capture(event, sanitize(event, props));
  } catch {
    // Analytics must never break the app.
  }
}

export function identifyPerson(person: AnalyticsPerson): void {
  if (!ready || identifiedAs === person.id) return;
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
  if (!ready) return;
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
