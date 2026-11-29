import { assertEquals, assertThrows } from '@std/assert';
import { publishableKey, secretKey } from './keys.ts';

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (role: string) => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify({ iss: 'supabase', role }))}.sig`;
const ANON = jwt('anon');
const SERVICE = jwt('service_role');
const envOf = (vars: Record<string, string>) => ({ get: (k: string) => vars[k] });

Deno.test('keys: legacy keys only (today, and the local stack)', () => {
  const env = envOf({ SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE });
  assertEquals(secretKey(env), SERVICE);
  assertEquals(publishableKey(env), ANON);
});

Deno.test('keys: the new keys win once Supabase injects them', () => {
  const env = envOf({
    SUPABASE_ANON_KEY: ANON,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_abc' }),
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_abc' }),
  });
  assertEquals(secretKey(env), 'sb_secret_abc');
  assertEquals(publishableKey(env), 'sb_publishable_abc');
});

Deno.test('keys: legacy keys disabled (their env vars may be gone or empty)', () => {
  const env = envOf({
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_abc' }),
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_abc' }),
  });
  assertEquals(secretKey(env), 'sb_secret_abc');
  assertEquals(publishableKey(env), 'sb_publishable_abc');
});

Deno.test('keys: a single key with another name is used too', () => {
  const env = envOf({ SUPABASE_SECRET_KEYS: JSON.stringify({ functions: 'sb_secret_b' }), SUPABASE_SERVICE_ROLE_KEY: SERVICE });
  assertEquals(secretKey(env), 'sb_secret_b');
});

Deno.test('keys: nothing set fails loudly instead of creating a keyless client', () => {
  assertThrows(() => secretKey(envOf({})));
  assertThrows(() => publishableKey(envOf({})));
});
