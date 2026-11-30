import { fetchAccess, reportPausedRefusal } from './access';
import { supabase } from './supabase';

/**
 * Asks the server whether this account is paused right now (my_access). For refusals that don't say why: Storage turns a
 * paused client's photo upload into a plain policy refusal. True also tells the paused screen (reportPausedRefusal).
 */
export async function confirmPaused(): Promise<boolean> {
  const status = await fetchAccess({ read: () => supabase.rpc('my_access') }, 4000);
  if (status !== 'paused') return false;
  reportPausedRefusal();
  return true;
}
