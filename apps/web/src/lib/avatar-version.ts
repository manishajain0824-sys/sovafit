// Pure, so it is unit tested; avatar-url.ts signs the links.

/** `?v=` from the profile's updated_at, so a replaced photo (same path) is never served from the browser cache. */
export function withVersion(url: string, updatedAt: string | null | undefined): string {
  const parsed = updatedAt ? Date.parse(updatedAt) : 0;
  return `${url}${url.includes('?') ? '&' : '?'}v=${Number.isNaN(parsed) ? 0 : parsed}`;
}
