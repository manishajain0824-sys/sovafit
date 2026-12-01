import { secretSupabaseKey } from '@caltracker/shared';
import type { VouchConfig } from './vouch';

/**
 * The /api/vouch settings from a set of variables: the Worker's env bindings (worker.ts) or process.env (the Next.js
 * route, app/api/vouch/route.ts). The public URL and key are build-time values, passed in by the caller.
 */
export function vouchConfig(vars: Record<string, unknown>, publicEnv: { supabaseUrl: string; supabasePublicKey: string }): VouchConfig {
  const str = (name: string) => {
    const v = vars[name];
    return typeof v === 'string' ? v : undefined;
  };
  let secretKey: string | null;
  try {
    secretKey = secretSupabaseKey(str('SUPABASE_SECRET_KEY'), str('SUPABASE_SERVICE_ROLE_KEY'));
  } catch {
    secretKey = null; // missing, or a public key where the secret belongs: refuse every vouch
  }
  return { ...publicEnv, secretKey, trustedDeviceSecret: str('TRUSTED_DEVICE_SECRET') ?? null };
}
