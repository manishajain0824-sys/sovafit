// Server reads for Swap today's workout: the coach's switch (client_settings), which planned workouts have a log done
// instead (workout_logs.replaces_workout_id) and the client's past workouts. Writes go through save_workout_log, with
// the log's "swap" key. Every read here is new in this build; a failure shows the screen as if there were no swaps.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LOG_STATUSES, type PastWorkout } from '@caltracker/shared';
import { todayCacheKey } from './device-cache-keys';
import { supabase } from './supabase';
import { allowSwapFrom, parseCachedAllowSwap, type ServerSwapLog } from './workout-swap-logic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How many finished workouts to read for "Do a past workout" (repeats are shown once, so fewer show). */
const PAST_READ = 100;

async function myId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

const allowKey = (userId: string) => todayCacheKey('swapAllowed', userId);

/** The switch as last read on this phone, or null when it was never read. */
export async function readCachedAllowSwap(): Promise<boolean | null> {
  try {
    const me = await myId();
    return me ? parseCachedAllowSwap(await AsyncStorage.getItem(allowKey(me))) : null;
  } catch {
    return null;
  }
}

/** Whether the coach lets this client swap today's workout (no row: off). Saved on the phone for reading offline. */
export async function fetchAllowWorkoutSwap(): Promise<boolean> {
  const me = await myId();
  if (!me) return false;
  const { data, error } = await supabase.from('client_settings').select('allow_workout_swap').eq('user_id', me).maybeSingle();
  if (error) throw new Error(`client settings: ${error.message}`);
  const on = allowSwapFrom(data);
  void AsyncStorage.setItem(allowKey(me), on ? 'true' : 'false').catch(() => undefined);
  return on;
}

/** The client's logs (not discarded) done instead of any of these planned workouts. */
export async function fetchSwapLogs(workoutIds: readonly string[]): Promise<ServerSwapLog[]> {
  const ids = [...new Set(workoutIds)].filter((id) => UUID.test(id));
  const me = await myId();
  if (ids.length === 0 || !me) return [];
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, name, status, replaces_workout_id, swap_kind')
    .eq('client_id', me)
    .neq('status', 'discarded')
    .in('replaces_workout_id', ids);
  if (error) throw new Error(`swap logs: ${error.message}`);
  return data.flatMap((r) =>
    r.replaces_workout_id && (r.swap_kind === 'past' || r.swap_kind === 'own') && LOG_STATUSES.includes(r.status)
      ? [{ id: r.id, name: r.name, replacesWorkoutId: r.replaces_workout_id, swapKind: r.swap_kind, status: r.status }]
      : [],
  );
}

/** The client's finished workouts, newest first, for "Do a past workout" (pastWorkoutChoices shows repeats once). */
export async function fetchPastWorkouts(): Promise<PastWorkout[]> {
  const me = await myId();
  if (!me) return [];
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, name, finished_at')
    .eq('client_id', me)
    .eq('status', 'completed')
    .not('finished_at', 'is', null)
    .order('finished_at', { ascending: false })
    .limit(PAST_READ);
  if (error) throw new Error(`past workouts: ${error.message}`);
  return data.flatMap((r) => (r.finished_at ? [{ logId: r.id, name: r.name, finishedAt: r.finished_at }] : []));
}
