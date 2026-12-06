// The switch for the new client logger (logger v2: the approved interactive mock-up, version 16, 1 Dec 2026).
//
// Who sees it:
// - Production: ONLY internal accounts (the owner and the team): the signed-in caller for whom the live RPC
//   public.analytics_internal() returns true (the same check the coach site uses, apps/web/src/lib/coach-gate/
//   chrome-data.ts). Every client keeps the classic logger. The answer is cached per signed-in user (in memory and on
//   the phone): the saved answer is used at once on launch (so an internal account never starts on classic and
//   switches mid-session) and refreshed in the background. A failed call keeps the saved answer, else counts as false,
//   and is asked again next launch. An answer that arrives after Sign out is dropped, never saved.
// - LOGGER_V2_EVERYONE = true gives it to every client: a one-line over-the-air update, no build, no migration.
// - A development or explicit staging build (canPreviewLoggerV2) keeps the "New logger (preview)" switch on Profile:
//   its saved choice wins there; unsaved, it follows the rules above (or LOGGER_V2_ENABLED).
//
// Why not a remote switch in app_config: the app's app_config switches are server columns read by the phone
// (use-new-stickers.ts), so a new one needs a migration, and this work ships without a schema change. A local
// constant flipped by an over-the-air update does the same job.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useSession } from './session';

/** Every client gets the new logger (not only internal accounts). Flip to true to roll it out: one OTA. */
export const LOGGER_V2_EVERYONE = true;

/** The preview switch's starting value on a development or staging build. Production ignores it. */
export const LOGGER_V2_ENABLED = false;

/** Where this phone keeps each signed-in user's internal answer (`<prefix><user id>`: '1' or '0'). */
export const LOGGER_V2_INTERNAL_KEY_PREFIX = 'caltracker.loggerV2Internal.';

/** Where this phone's preview switch is saved (a phone-only preference; Sign out forgets it). */
export const LOGGER_V2_PREVIEW_KEY = 'caltracker.loggerV2Preview';

/**
 * FNV-1a (32-bit) of the staging Supabase project's URL, as 8 hex digits. The URL itself must never appear in this
 * file: every bundle carries this code, and the over-the-air guard (scripts/update-guards.js) rightly refuses a
 * production bundle that contains the staging URL anywhere. A unit test checks this matches
 * plugins/release-env.js's STAGING_SUPABASE_URL (and differs from the production URL's).
 */
export const STAGING_SUPABASE_URL_FNV1A = '3c68a775';

/** FNV-1a (32-bit) of a string's UTF-16 code units, as 8 lowercase hex digits. Only for telling builds apart. */
export function fnv1a32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Whether `url` (the bundle's Supabase URL) is the staging project's. */
export function isStagingSupabaseUrl(url: string | undefined): boolean {
  return typeof url === 'string' && url !== '' && fnv1a32(url) === STAGING_SUPABASE_URL_FNV1A;
}

export type BuildKind = {
  dev: boolean;
  /** The update channel the build asks for; null when unset or unreadable. */
  channel: string | null;
  /** The bundle talks to the staging Supabase project. */
  stagingBackend: boolean;
};

/**
 * The preview switch shows ONLY in a development build (__DEV__) or an explicit staging build: the staging channel AND
 * the staging database. A build prebuilt without SOVAFIT_UPDATE_CHANNEL also reports "staging"
 * (plugins/with-update-channel.js), and TestFlight builds are made locally (build-upload.sh), so the channel alone
 * isn't trusted: a release build bundling the production database never shows it. Unset or unknown means hidden.
 */
export function canPreviewLoggerV2(build: BuildKind): boolean {
  if (build.dev) return true;
  return build.channel === 'staging' && build.stagingBackend;
}

export type LoggerV2Inputs = {
  /** LOGGER_V2_EVERYONE. */
  everyone: boolean;
  /** LOGGER_V2_ENABLED: the preview switch's default. */
  enabled: boolean;
  build: BuildKind;
  /** The preview switch's saved choice; null while nothing is saved on this phone. */
  preview: boolean | null;
  /** public.analytics_internal() for the signed-in user; false while unknown, signed out, or when the call failed. */
  internal: boolean;
};

/**
 * Whether the new logger draws. Any build: everyone (LOGGER_V2_EVERYONE) or an internal account. A development or
 * staging build: the preview switch's saved choice wins; unsaved, the same rule or the switch's default.
 */
export function loggerV2On({ everyone, enabled, build, preview, internal }: LoggerV2Inputs): boolean {
  const rollout = everyone || internal;
  if (!canPreviewLoggerV2(build)) return rollout;
  return preview ?? (rollout || enabled);
}

/** Each signed-in user's internal answer, once known (memory; the phone keeps a copy under the key prefix). */
const internalCache = new Map<string, boolean>();
/** Users asked the server this app session (the answer is refreshed once per launch). */
const refreshed = new Set<string>();
const internalAsks = new Map<string, Promise<boolean | null>>();

/** The answer this phone already has for `userId` (memory, else saved), at once; null when it has none. */
export async function savedInternal(userId: string): Promise<boolean | null> {
  const known = internalCache.get(userId);
  if (known !== undefined) return known;
  const saved = await AsyncStorage.getItem(LOGGER_V2_INTERNAL_KEY_PREFIX + userId).catch(() => null);
  if (saved !== '1' && saved !== '0') return null;
  if (!internalCache.has(userId)) internalCache.set(userId, saved === '1');
  return internalCache.get(userId)!;
}

/**
 * Asks the server (`ask`, the RPC) for `userId`, once per launch (at most one call at a time). A failure keeps what
 * the phone has (a saved 'true' stays true: only an account already confirmed internal on this phone) and is asked
 * again next time. The answer is kept only while `userId` is still the one signed in (`signedInAs`), so nothing is
 * written back after Sign out. Resolves to the answer, or null when there was none (failed and nothing saved).
 */
export function refreshInternal(userId: string, ask: () => Promise<boolean>, signedInAs: () => Promise<string | null>): Promise<boolean | null> {
  if (refreshed.has(userId)) return Promise.resolve(internalCache.get(userId) ?? null);
  const asking = internalAsks.get(userId);
  if (asking) return asking;
  const run = (async (): Promise<boolean | null> => {
    const fresh = await ask().then(
      (v) => v === true,
      () => null,
    );
    if (fresh === null) return savedInternal(userId);
    const now = await signedInAs().catch(() => null);
    if (now !== userId) return null;
    refreshed.add(userId);
    internalCache.set(userId, fresh);
    await AsyncStorage.setItem(LOGGER_V2_INTERNAL_KEY_PREFIX + userId, fresh ? '1' : '0').catch(() => undefined);
    return fresh;
  })().finally(() => internalAsks.delete(userId));
  internalAsks.set(userId, run);
  return run;
}

/** For tests: forget every cached answer. */
export function resetInternalCache(): void {
  internalCache.clear();
  internalAsks.clear();
  refreshed.clear();
}

/** The live RPC (authenticated only): true for the owner's and the team's accounts. */
async function askInternal(): Promise<boolean> {
  const { data, error } = await supabase.rpc('analytics_internal');
  if (error) throw error;
  return data === true;
}

/** Who is signed in now (the RPC's answer is kept only for them). */
async function signedInUser(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * Whether the signed-in user is internal: the phone's saved answer at once, refreshed in the background; false while
 * unknown or signed out. Shared by every internal-accounts-only switch (also swap-without-start-flag.ts).
 */
export function useInternalAccount(): boolean {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [answer, setAnswer] = useState<{ userId: string; internal: boolean } | null>(() =>
    userId && internalCache.has(userId) ? { userId, internal: internalCache.get(userId)! } : null,
  );
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void savedInternal(userId)
      .then((saved) => {
        if (alive && saved !== null) setAnswer({ userId, internal: saved });
        return refreshInternal(userId, askInternal, signedInUser);
      })
      .then((fresh) => {
        if (alive && fresh !== null) setAnswer({ userId, internal: fresh });
      });
    return () => {
      alive = false;
    };
  }, [userId]);
  if (!userId) return false;
  if (answer?.userId === userId) return answer.internal;
  return internalCache.get(userId) ?? false;
}

/** This build: development (__DEV__), its update channel, and whether it bundles the staging database. */
export function thisBuild(): BuildKind {
  let channel: string | null;
  try {
    channel = typeof Updates.channel === 'string' && Updates.channel !== '' ? Updates.channel : null;
  } catch {
    channel = null;
  }
  // Static access, so Expo inlines it at bundle time.
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string | undefined;
  return { dev: typeof __DEV__ !== 'undefined' && __DEV__, channel, stagingBackend: isStagingSupabaseUrl(url) };
}

/** This phone's saved preview choice: undefined until read, null when nothing is saved. */
let preview: boolean | null | undefined;
const listeners = new Set<(on: boolean | null) => void>();

async function readPreview(): Promise<boolean | null> {
  if (preview !== undefined) return preview;
  try {
    const v = await AsyncStorage.getItem(LOGGER_V2_PREVIEW_KEY);
    preview = v === '1' ? true : v === '0' ? false : null;
  } catch {
    preview = null;
  }
  return preview;
}

/** Turns this phone's preview on or off (the hidden Profile switch). Takes effect the next time the logger opens. */
export async function setLoggerV2Preview(on: boolean): Promise<void> {
  preview = on;
  listeners.forEach((l) => l(on));
  try {
    // Saved both ways, so a choice survives a change of the default.
    await AsyncStorage.setItem(LOGGER_V2_PREVIEW_KEY, on ? '1' : '0');
  } catch {
    // Only a preview: not saved, it is simply back at the default after a restart.
  }
}

/** This phone's saved preview choice (null when nothing is saved, or until it is read). */
function useSavedPreview(): boolean | null {
  const [on, setOn] = useState<boolean | null>(preview ?? null);
  useEffect(() => {
    let alive = true;
    listeners.add(setOn);
    void readPreview().then((v) => alive && setOn(v));
    return () => {
      alive = false;
      listeners.delete(setOn);
    };
  }, []);
  return on;
}

/** The preview switch's value: what the logger would draw on this (preview) build. */
export function useLoggerV2Preview(): boolean {
  return useLoggerV2();
}

/** Whether the logger draws the new design now. */
export function useLoggerV2(): boolean {
  const preview = useSavedPreview();
  const internal = useInternalAccount();
  return loggerV2On({ everyone: LOGGER_V2_EVERYONE, enabled: LOGGER_V2_ENABLED, build: thisBuild(), preview, internal });
}
