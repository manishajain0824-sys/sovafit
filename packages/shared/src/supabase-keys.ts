// Which Supabase API key to use (docs/runbooks/supabase-api-keys.md).
// Supabase is replacing the legacy JWT keys (anon, service_role) with publishable (sb_publishable_…) and secret
// (sb_secret_…) keys. Until the cut-over every consumer accepts both: the new key when it is configured, else the
// legacy one, so switching is only a matter of setting the new secrets. Pure functions: callers pass the env values
// in (Next.js and Expo only inline NEXT_PUBLIC_ / EXPO_PUBLIC_ values that are read literally at the call site).

export type SupabaseKeyKind = 'publishable' | 'secret' | 'legacy_anon' | 'legacy_service_role' | 'unknown';

/** What kind of key this is, from its prefix (new keys) or its role claim (legacy JWT keys). Never verifies it. */
export function supabaseKeyKind(key: string | undefined | null): SupabaseKeyKind {
  if (!key) return 'unknown';
  if (key.startsWith('sb_publishable_')) return 'publishable';
  if (key.startsWith('sb_secret_')) return 'secret';
  const payload = key.split('.')[1];
  if (!key.startsWith('eyJ') || !payload) return 'unknown';
  try {
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const role = (JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { role?: unknown }).role;
    if (role === 'anon') return 'legacy_anon';
    if (role === 'service_role') return 'legacy_service_role';
  } catch {
    // Not a readable JWT.
  }
  return 'unknown';
}

const set = (v: string | undefined | null): string | undefined => (v && v.trim() ? v.trim() : undefined);

/**
 * The key for code anyone can read (web pages, the phone app, the admin site): the publishable key when set, else the
 * legacy anon key. Throws on a secret or service_role key, which would bypass every security rule if shipped.
 */
export function publicSupabaseKey(publishable: string | undefined | null, legacyAnon: string | undefined | null): string {
  const key = set(publishable) ?? set(legacyAnon);
  if (!key) throw new Error('Supabase key missing: set the publishable key (or the legacy anon key).');
  const kind = supabaseKeyKind(key);
  if (kind === 'secret' || kind === 'legacy_service_role') {
    throw new Error('A secret (service_role) Supabase key was given where the public publishable key belongs.');
  }
  return key;
}

/**
 * The key for trusted servers only (Edge Functions, the web Worker's sign-in security store, seed scripts): the secret
 * key when set, else the legacy service_role key. Throws on a publishable or anon key, which would quietly act as anon.
 */
export function secretSupabaseKey(secret: string | undefined | null, legacyServiceRole: string | undefined | null): string {
  const key = set(secret) ?? set(legacyServiceRole);
  if (!key) throw new Error('Supabase secret key missing: set the secret key (or the legacy service_role key).');
  const kind = supabaseKeyKind(key);
  if (kind === 'publishable' || kind === 'legacy_anon') {
    throw new Error(`A public Supabase key (${kind === 'publishable' ? 'publishable' : 'anon'}) was given where the secret key belongs.`);
  }
  return key;
}

/**
 * One key from the JSON object Supabase puts in Edge Functions' SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS
 * ({ "<name>": "<key>" }): the one called `name` ('default' unless given), or the only one there is. Undefined when
 * unset, unreadable or ambiguous, so the caller falls back to the legacy key.
 */
export function namedSupabaseKey(json: string | undefined | null, name = 'default'): string | undefined {
  if (!set(json)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json as string);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const keys = parsed as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === 'string' ? set(v) : undefined);
  if (name in keys) return pick(keys[name]);
  const values = Object.values(keys);
  return values.length === 1 ? pick(values[0]) : undefined;
}
