import { updateStatus, type UpdateStatus } from '@caltracker/shared';

// The required "update the app" screen (minimal, build 13). Pure, so it's unit-tested;
// use-update-gate.ts reads the build and the config, and components/update-gate.tsx draws the screen.

export type GateConfig = { minBuild: number; latestBuild: number; updateUrl: string };
export type GateCheck = { status: UpdateStatus; config: GateConfig | null };

/** Reads public.app_config's single row (the Supabase query, kept out so the logic is testable). */
export type UpdateConfigSource = { read: () => PromiseLike<{ data: unknown; error: unknown }> };

/** A slow network must never hold the app: past this the check gives up and lets the user in. */
export const CONFIG_TIMEOUT_MS = 8000;

/** The minimal update screen (build 13): the app icon, a headline, one line and one button (updateStore names it). */
export const UPDATE_GATE_COPY = {
  headline: 'Update Sovafit',
  body: 'A new version is ready.',
} as const;

export type UpdateStore = 'TestFlight' | 'the App Store' | 'Google Play';

/** Which phone's numbers the gate reads: each platform has its own builds and store in app_config. */
export type GatePlatform = 'ios' | 'android';

/** Where Android updates come from when app_config.android_update_url is empty: the Play Store listing. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=app.sovafit.client';

/** app_config's columns for each platform (Android's are nullable: null = no gate on Android). */
export const GATE_COLUMNS: Record<GatePlatform, { min: string; latest: string; url: string }> = {
  ios: { min: 'ios_min_build', latest: 'ios_latest_build', url: 'ios_update_url' },
  android: { min: 'android_min_build', latest: 'android_latest_build', url: 'android_update_url' },
};

/** The select list for a platform's gate (iOS reads exactly the columns it always did). */
export function gateSelect(platform: GatePlatform): string {
  const c = GATE_COLUMNS[platform];
  return `${c.min}, ${c.latest}, ${c.url}`;
}

/** The gate's platform for Platform.OS: Android has its own numbers; everything else reads iOS's. */
export function gatePlatform(os: string): GatePlatform {
  return os === 'android' ? 'android' : 'ios';
}

/**
 * Where the update link sends people, so the button names the right place once the app is on the App Store
 * (App Review rejects TestFlight wording in a store build). Only testflight.apple.com links say TestFlight; Play
 * links (play.google.com, market://) say Google Play.
 */
export function updateStore(url: string): UpdateStore {
  // A pattern, not new URL(): React Native's URL has no hostname getter.
  const u = url.trim();
  if (/^https?:\/\/testflight\.apple\.com(?:[/:?#]|$)/i.test(u)) return 'TestFlight';
  if (/^(?:https?:\/\/play\.google\.com(?:[/:?#]|$)|market:)/i.test(u)) return 'Google Play';
  return 'the App Store';
}

/** The update button's label for a config's update link. */
export function updateButtonLabel(url: string): string {
  return `Update in ${updateStore(url)}`;
}

/** expo-application's nativeBuildVersion ("3") as a number, or null when it's missing or not a whole number. */
export function parseBuild(build: string | null | undefined): number | null {
  const s = (build ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : null;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/**
 * A platform's config from the app_config row, or null (no gate) when its numbers are missing: Android's columns are
 * null until someone sets them, and an app newer than the database (columns not there yet) reads an error, also null.
 */
export function configFromRow(r: Record<string, unknown>, platform: GatePlatform): GateConfig | null {
  const c = GATE_COLUMNS[platform];
  const min = r[c.min];
  const latest = r[c.latest];
  const url = r[c.url];
  if (!isCount(min) || !isCount(latest)) return null;
  if (platform === 'android') return { minBuild: min, latestBuild: latest, updateUrl: typeof url === 'string' && url.trim() ? url : PLAY_STORE_URL };
  if (typeof url !== 'string') return null;
  return { minBuild: min, latestBuild: latest, updateUrl: url };
}

/** The config, or null when it can't be read (offline, error, timeout, unexpected shape). Never throws. */
export async function fetchUpdateConfig(source: UpdateConfigSource, timeoutMs = CONFIG_TIMEOUT_MS, platform: GatePlatform = 'ios'): Promise<GateConfig | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const read = (async (): Promise<GateConfig | null> => {
    const { data, error } = await source.read();
    if (error || typeof data !== 'object' || data === null) return null;
    return configFromRow(data as Record<string, unknown>, platform);
  })().catch(() => null);
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether this build must update before it can be used. */
export async function checkForUpdate(source: UpdateConfigSource, nativeBuild: string | null | undefined, platform: GatePlatform = 'ios'): Promise<GateCheck> {
  const config = await fetchUpdateConfig(source, CONFIG_TIMEOUT_MS, platform);
  return { status: updateStatus(parseBuild(nativeBuild), config), config };
}
