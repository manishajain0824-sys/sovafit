// The switch for the new client logger (logger v2, Luis's direction, owner-approved mock-up 30 Nov 2026).
//
// OFF in production. LOGGER_V2_ENABLED turns it on for everyone (a later OTA once the owner has tried it). Until
// then a hidden "New logger (preview)" switch on Profile turns it on for this phone only, and only in a development
// build or an explicit staging build (canPreviewLoggerV2); every other build never sees the switch, and its saved
// value is ignored there. With it off, the current logger draws exactly as before.
//
// Why not a remote switch in app_config: the app's app_config switches are server columns read by the phone
// (use-new-stickers.ts), so a new one needs a migration, and this work ships without a schema change. A local
// constant flipped by an over-the-air update does the same job.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';

/** The new logger for everyone. Keep false until the owner has tried it. */
export const LOGGER_V2_ENABLED = false;

/** Where this phone's preview switch is saved (a phone-only preference; Sign out forgets it). */
export const LOGGER_V2_PREVIEW_KEY = 'caltracker.loggerV2Preview';

/**
 * The staging Supabase project's URL (public; the same value as plugins/release-env.js's STAGING_SUPABASE_URL, which a
 * unit test checks). Only a bundle pointed at it counts as a staging build.
 */
export const STAGING_SUPABASE_URL = 'https://ebyatnchismchxdlgjnl.supabase.co';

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

/** Whether the new logger draws: on for everyone, or the preview switch on a build that allows it. */
export function loggerV2On(enabled: boolean, build: BuildKind, preview: boolean): boolean {
  return enabled || (canPreviewLoggerV2(build) && preview);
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
  return { dev: typeof __DEV__ !== 'undefined' && __DEV__, channel, stagingBackend: url === STAGING_SUPABASE_URL };
}

let preview: boolean | null = null;
const listeners = new Set<(on: boolean) => void>();

async function readPreview(): Promise<boolean> {
  if (preview !== null) return preview;
  try {
    preview = (await AsyncStorage.getItem(LOGGER_V2_PREVIEW_KEY)) === '1';
  } catch {
    preview = false;
  }
  return preview;
}

/** Turns this phone's preview on or off (the hidden Profile switch). Takes effect the next time the logger opens. */
export async function setLoggerV2Preview(on: boolean): Promise<void> {
  preview = on;
  listeners.forEach((l) => l(on));
  try {
    if (on) await AsyncStorage.setItem(LOGGER_V2_PREVIEW_KEY, '1');
    else await AsyncStorage.removeItem(LOGGER_V2_PREVIEW_KEY);
  } catch {
    // Only a preview: not saved, it is simply off after a restart.
  }
}

/** The preview switch's value (false until read). */
export function useLoggerV2Preview(): boolean {
  const [on, setOn] = useState(preview ?? false);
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

/** Whether the logger draws the new design now. */
export function useLoggerV2(): boolean {
  const on = useLoggerV2Preview();
  return loggerV2On(LOGGER_V2_ENABLED, thisBuild(), on);
}
