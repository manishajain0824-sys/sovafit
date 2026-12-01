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

export type UpdateStore = 'TestFlight' | 'the App Store';

/**
 * Where app_config.ios_update_url sends people, so the button names the right place once the app is on the App Store
 * (App Review rejects TestFlight wording in a store build). Only testflight.apple.com links say TestFlight.
 */
export function updateStore(url: string): UpdateStore {
  // A pattern, not new URL(): React Native's URL has no hostname getter.
  return /^https?:\/\/testflight\.apple\.com(?:[/:?#]|$)/i.test(url.trim()) ? 'TestFlight' : 'the App Store';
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

/** The config, or null when it can't be read (offline, error, timeout, unexpected shape). Never throws. */
export async function fetchUpdateConfig(source: UpdateConfigSource, timeoutMs = CONFIG_TIMEOUT_MS): Promise<GateConfig | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const read = (async (): Promise<GateConfig | null> => {
    const { data, error } = await source.read();
    if (error || typeof data !== 'object' || data === null) return null;
    const r = data as Record<string, unknown>;
    if (!isCount(r.ios_min_build) || !isCount(r.ios_latest_build) || typeof r.ios_update_url !== 'string') return null;
    return { minBuild: r.ios_min_build, latestBuild: r.ios_latest_build, updateUrl: r.ios_update_url };
  })().catch(() => null);
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether this build must update before it can be used. */
export async function checkForUpdate(source: UpdateConfigSource, nativeBuild: string | null | undefined): Promise<GateCheck> {
  const config = await fetchUpdateConfig(source);
  return { status: updateStatus(parseBuild(nativeBuild), config), config };
}
