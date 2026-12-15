import { createClient } from '@supabase/supabase-js';
import { publicSupabaseKey, type Database } from '@caltracker/shared';
import { authStorageKey, pkceVerifierKey } from './auth-keys';
import type { VerifierStore } from './confirm-link';
import { createLimitedFetch } from './request-limiter';
import { largeSecureStore } from './secure-storage';

const MAX_IN_FLIGHT = 5;
const REQUEST_TIMEOUT_MS = 20_000;

// Only the public URL and the public key ship in the app (access is enforced by RLS): the publishable key
// (sb_publishable_…, build 17 on) or, for older .env.local files, the legacy anon key (docs/runbooks/supabase-api-keys.md).
// publicSupabaseKey refuses a secret / service_role key. Changing the key does not sign anyone out (see storageKey).
// Expo's process.env typing is loose (any); cast to the real shape. Access must stay static for inlining.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string | undefined;
if (!url) throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL. Run `pnpm --filter mobile env:local`.');
const publicKey = publicSupabaseKey(
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string | undefined,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string | undefined,
);

// supabase-js's own default key, spelled out so the confirmation retry below addresses the same entry.
// Changing it would sign everyone out.
const storageKey = authStorageKey(url);

/** Reads the stored session straight from the phone (no refresh, no network): only for drawing the first screen. */
export const readStoredSessionRaw = (): Promise<string | null> => largeSecureStore.getItem(storageKey);

export const supabase = createClient<Database>(url, publicKey, {
  auth: {
    storageKey,
    storage: largeSecureStore,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // PKCE: the code verifier is stored through the same adapter, so a deep link can only complete
    // a sign-up that started in this app (no injected tokens).
    flowType: 'pkce',
  },
  // At most 5 requests in flight from this phone and a real 20 s timeout (request-limiter.ts). Storage uploads and
  // the realtime socket are exempt. A timeout reaches callers as an ordinary fetch error (offline handling as before).
  global: { fetch: createLimitedFetch((...args) => fetch(...args), { max: MAX_IN_FLIGHT, timeoutMs: REQUEST_TIMEOUT_MS }) },
});

// The PKCE verifier key supabase-js reads when exchanging a code without a flow id (our case).
// completeConfirmation() restores it if a dropped connection made supabase-js delete it.
const verifierKey = pkceVerifierKey(storageKey);
export const pkceVerifier: VerifierStore = {
  read: () => largeSecureStore.getItem(verifierKey),
  restore: (verifier) => largeSecureStore.setItem(verifierKey, verifier),
};
