// The switch for the new client logger (logger v2, Luis's direction, owner-approved mock-up 30 Nov 2026).
//
// OFF in production. LOGGER_V2_ENABLED turns it on for everyone (a later OTA once the owner has tried it). Until
// then a hidden "New logger (preview)" switch on Profile turns it on for this phone only, and only in a development
// build or a build on the staging channel; production phones never see the switch, and its saved value is ignored
// there. With it off, the current logger draws exactly as before.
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

export type BuildKind = { dev: boolean; channel: string | null };

/** The preview switch shows only in a development build or a staging one; never in production. */
export function canPreviewLoggerV2(build: BuildKind): boolean {
  return build.dev || build.channel === 'staging';
}

/** Whether the new logger draws: on for everyone, or the preview switch on a build that allows it. */
export function loggerV2On(enabled: boolean, build: BuildKind, preview: boolean): boolean {
  return enabled || (canPreviewLoggerV2(build) && preview);
}

/** This build: development (__DEV__) or its update channel ("staging", "production"; null when unknown). */
export function thisBuild(): BuildKind {
  let channel: string | null;
  try {
    channel = Updates.channel ?? null;
  } catch {
    channel = null;
  }
  return { dev: typeof __DEV__ !== 'undefined' && __DEV__, channel };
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
