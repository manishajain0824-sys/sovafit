import { supabase } from './supabase';

/** True when supabase-js still holds a sign-in (false after a failed refresh: requests then carry only the public key). */
export async function hasSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session !== null;
}
