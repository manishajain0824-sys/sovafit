// Cookie reading for the Worker's own handlers (worker.ts), without Next.js or @supabase/ssr. Pure.

/** Every cookie in a Cookie header, by name (the first one wins, as browsers send the most specific first). */
export function parseCookies(header: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (!name || out.has(name)) continue;
    let value = part.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // Not URI-encoded: keep it as sent.
    }
    out.set(name, value);
  }
  return out;
}

/** @supabase/ssr's cookie name for a project URL (supabase-js's default storage key). */
export function supabaseStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

/** Is there a Supabase session cookie at all (any project)? Says nothing about whether it is valid. */
export function hasSupabaseSessionCookie(header: string | null): boolean {
  for (const name of parseCookies(header).keys()) if (/^sb-[^.]+-auth-token(\.\d+)?$/.test(name)) return true;
  return false;
}

function base64UrlToString(text: string): string | null {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) return null;
  try {
    const t = text.replace(/=+$/, '');
    const bin = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (t.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/**
 * The access token in the browser's Supabase session cookie, as @supabase/ssr writes it: one cookie or chunks
 * `<key>.0`, `<key>.1`…, the value JSON, optionally `base64-` + base64url(JSON). Null when missing or unreadable. The
 * token is NOT verified here: the caller must have Supabase Auth check it.
 */
export function supabaseAccessToken(header: string | null, storageKey: string): string | null {
  const cookies = parseCookies(header);
  let raw = cookies.get(storageKey) ?? null;
  if (!raw) {
    const chunks: string[] = [];
    for (let i = 0; i < 32; i++) {
      const chunk = cookies.get(`${storageKey}.${i}`);
      if (!chunk) break;
      chunks.push(chunk);
    }
    raw = chunks.length ? chunks.join('') : null;
  }
  if (!raw) return null;
  const json = raw.startsWith('base64-') ? base64UrlToString(raw.slice('base64-'.length)) : raw;
  if (!json) return null;
  try {
    const session = JSON.parse(json) as unknown;
    const token = session && typeof session === 'object' ? (session as { access_token?: unknown }).access_token : null;
    return typeof token === 'string' && token.length > 0 && token.length < 8192 ? token : null;
  } catch {
    return null;
  }
}

/** A JWT's payload, decoded WITHOUT checking its signature (only after Supabase Auth accepted the token). */
export function jwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  const json = base64UrlToString(parts[1]);
  if (!json) return null;
  try {
    const p = JSON.parse(json) as unknown;
    return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
