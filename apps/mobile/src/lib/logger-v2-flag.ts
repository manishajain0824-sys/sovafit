// The switch for the new client logger (logger v2, Luis's direction, owner-approved mock-up 30 Nov 2026).
//
// OFF in production, always (owner, 1 Dec 2026: v2's navigation is being redesigned, phones went back to the classic
// logger). A production build never draws logger v2, whatever LOGGER_V2_ENABLED says or this phone saved: it never
// sees the switch below, and loggerV2On() returns false for any build that may not preview. A development or explicit
// staging build (canPreviewLoggerV2) keeps the "New logger (preview)" switch on Profile, which starts at
// LOGGER_V2_ENABLED (off) and can be turned on for that phone. Turning v2 on for everyone again is a code change to
// loggerV2On(), not just this constant.
//
// Why not a remote switch in app_config: the app's app_config switches are server columns read by the phone
// (use-new-stickers.ts), so a new one needs a migration, and this work ships without a schema change. A local
// constant flipped by an over-the-air update does the same job.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';

/** The preview switch's starting value on a development or staging build. Production ignores it (always classic). */
export const LOGGER_V2_ENABLED = false;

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

/**
 * Whether the new logger draws. Never on a build that may not preview (production is always the classic logger). On a
 * development or staging build: the preview switch's saved choice, else the default (`enabled`). `preview` is null
 * while nothing is saved on this phone.
 */
export function loggerV2On(enabled: boolean, build: BuildKind, preview: boolean | null): boolean {
  if (!canPreviewLoggerV2(build)) return false;
  return preview ?? enabled;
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

/** The preview switch's value: the saved choice, else the default. */
export function useLoggerV2Preview(): boolean {
  return useSavedPreview() ?? LOGGER_V2_ENABLED;
}

/** Whether the logger draws the new design now. */
export function useLoggerV2(): boolean {
  return loggerV2On(LOGGER_V2_ENABLED, thisBuild(), useSavedPreview());
}
