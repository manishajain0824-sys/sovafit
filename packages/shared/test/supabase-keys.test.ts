import { describe, expect, it } from 'vitest';
import { namedSupabaseKey, publicSupabaseKey, secretSupabaseKey, supabaseKeyKind } from '../src/index';

// A legacy key is a JWT whose payload carries the role. Signature is irrelevant here (nothing is verified).
const jwt = (payload: object) =>
  `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.sig`;
const ANON = jwt({ iss: 'supabase', ref: 'abc', role: 'anon' });
const SERVICE = jwt({ iss: 'supabase', ref: 'abc', role: 'service_role' });
const PUB = 'sb_publishable_unit_test';
const SECRET = 'sb_secret_unit_test';

describe('supabaseKeyKind', () => {
  it.each([
    [PUB, 'publishable'],
    [SECRET, 'secret'],
    [ANON, 'legacy_anon'],
    [SERVICE, 'legacy_service_role'],
    ['eyJnot-a-jwt', 'unknown'],
    ['', 'unknown'],
    [undefined, 'unknown'],
  ] as const)('%s is %s', (key, kind) => {
    expect(supabaseKeyKind(key)).toBe(kind);
  });
});

describe('publicSupabaseKey', () => {
  it('prefers the publishable key over the legacy anon key', () => {
    expect(publicSupabaseKey(PUB, ANON)).toBe(PUB);
  });
  it('falls back to the legacy anon key when the publishable key is unset or empty', () => {
    expect(publicSupabaseKey(undefined, ANON)).toBe(ANON);
    expect(publicSupabaseKey('', ANON)).toBe(ANON);
    expect(publicSupabaseKey('  ', ANON)).toBe(ANON);
  });
  it('throws when neither is set', () => {
    expect(() => publicSupabaseKey(undefined, '')).toThrow(/publishable/i);
  });
  it('refuses a secret or service_role key in either slot (it would ship in the app or page)', () => {
    expect(() => publicSupabaseKey(SECRET, ANON)).toThrow(/secret/i);
    expect(() => publicSupabaseKey(undefined, SERVICE)).toThrow(/secret/i);
  });
});

describe('secretSupabaseKey', () => {
  it('prefers the secret key over the legacy service_role key', () => {
    expect(secretSupabaseKey(SECRET, SERVICE)).toBe(SECRET);
  });
  it('falls back to the legacy service_role key', () => {
    expect(secretSupabaseKey(undefined, SERVICE)).toBe(SERVICE);
    expect(secretSupabaseKey('', SERVICE)).toBe(SERVICE);
  });
  it('throws when neither is set', () => {
    expect(() => secretSupabaseKey('', undefined)).toThrow(/secret/i);
  });
  it('refuses a public key where a secret one belongs (it would silently act as anon)', () => {
    expect(() => secretSupabaseKey(PUB, SERVICE)).toThrow(/publishable/i);
    expect(() => secretSupabaseKey(undefined, ANON)).toThrow(/anon/i);
  });
});

describe('namedSupabaseKey (SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS in Edge Functions)', () => {
  it('reads the key called default', () => {
    expect(namedSupabaseKey(JSON.stringify({ default: SECRET, other: 'sb_secret_x' }))).toBe(SECRET);
  });
  it('reads a named key', () => {
    expect(namedSupabaseKey(JSON.stringify({ default: SECRET, billing: 'sb_secret_b' }), 'billing')).toBe('sb_secret_b');
  });
  it('takes the only key when there is no default', () => {
    expect(namedSupabaseKey(JSON.stringify({ backend: SECRET }))).toBe(SECRET);
  });
  it('returns undefined when unset, empty, ambiguous or not JSON (the caller falls back to the legacy key)', () => {
    expect(namedSupabaseKey(undefined)).toBeUndefined();
    expect(namedSupabaseKey('')).toBeUndefined();
    expect(namedSupabaseKey('{}')).toBeUndefined();
    expect(namedSupabaseKey(JSON.stringify({ a: 'sb_secret_a', b: 'sb_secret_b' }))).toBeUndefined();
    expect(namedSupabaseKey('not json')).toBeUndefined();
    expect(namedSupabaseKey('["sb_secret_a"]')).toBeUndefined();
  });
});
