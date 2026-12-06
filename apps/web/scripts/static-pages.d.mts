// Types for scripts/static-pages.mjs (plain JavaScript run by node at the end of cf:build), for its tests.
export const STATIC_PAGES: string[];
export function everyPageHeaders(manifest: {
  headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
}): [string, string][];
export const SNAPSHOT_PAGES: string[];
export const NONCE_PLACEHOLDER: string;
export function snapshotOf(
  res: { status: number; headers: [string, string][]; html: string },
  siteKey: string,
): { html: string; headers: [string, string][] };
export const SHELL_PAGES: string[];
export function publicEnv(appDir: string, env?: Record<string, string | undefined>): { supabaseUrl: string; supabasePublicKey: string };
