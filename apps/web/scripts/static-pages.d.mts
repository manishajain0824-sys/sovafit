// Types for scripts/static-pages.mjs (plain JavaScript run by node at the end of cf:build), for its tests.
export const STATIC_PAGES: string[];
export function everyPageHeaders(manifest: {
  headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
}): [string, string][];
