// Reads and writes for the workouts a client added to their own coming rest days (client_added_workouts), and the copies
// kept on the phone so the cards show, open and start without signal. Adding and removing need signal: nothing is queued.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localToday, type Database, type IsoDate } from '@caltracker/shared';
import { addedFromRow, isAddedWorkout, nextStarted, parseStarted, type AddPick, type AddedWorkout, type StartedAdded } from './added-workouts-logic';
import { todayCacheKey } from './device-cache-keys';
import { isSignedInAs, myUserId, requireMyId } from './me';
import { supabase } from './supabase';
import { readSwapSource } from './workout-swap-api';
import { fromStoredSwapSource, nextStoredSwapSources, swapSourceKey, toStoredSwapSource, type PlannedSwap, type SwapSource } from './workout-swap-logic';

const SELECT = 'id, day, source_kind, source_id, name, log_id';
/** Up to 14 can wait at once (the server's limit). */
const SOURCES_MAX = 14;

const rowsKey = (userId: string) => todayCacheKey('addedWorkouts', userId);
const sourcesKey = (userId: string) => todayCacheKey('addedSources', userId);
const startedKey = (userId: string) => todayCacheKey('addedStarted', userId);

/** Keeps the server's code and hint, so the screen can say why (addRefusalText, removeRefusalText). */
const refused = (what: string, e: { message: string; code?: string; hint?: string }) =>
  Object.assign(new Error(`${what}: ${e.message}`), { code: e.code, hint: e.hint });

/** The client's added workouts from today on, started ones too. The caller saves them (saveAddedWorkouts). */
export async function fetchAddedWorkouts(today: IsoDate = localToday()): Promise<AddedWorkout[]> {
  const me = await requireMyId();
  const { data, error } = await supabase.from('client_added_workouts').select(SELECT).eq('client_id', me).gte('day', today).order('day').order('created_at');
  if (error) throw refused('added workouts', error);
  return data.flatMap((r) => addedFromRow(r) ?? []);
}

/**
 * Saves the rows on the phone. `userId`: who was signed in before they were read; nothing is saved once that is someone
 * else (a read may answer after Sign out or an account switch). Never throws: only a copy.
 */
export async function saveAddedWorkouts(userId: string, rows: readonly AddedWorkout[]): Promise<void> {
  if (!isSignedInAs(userId)) return;
  try {
    await AsyncStorage.setItem(rowsKey(userId), JSON.stringify(rows));
  } catch {
    // The server read is the truth.
  }
}

/** The rows as last read on this phone, or null when there is no copy. */
export async function readSavedAddedWorkouts(): Promise<AddedWorkout[] | null> {
  const me = await myUserId().catch(() => null);
  return me ? savedRowsOf(me) : null;
}

async function savedRowsOf(me: string): Promise<AddedWorkout[] | null> {
  try {
    const raw = await AsyncStorage.getItem(rowsKey(me));
    const v: unknown = raw === null ? null : JSON.parse(raw);
    return Array.isArray(v) ? v.filter(isAddedWorkout) : null;
  } catch {
    return null;
  }
}

/** Puts a workout on a coming rest day (add_workout_to_rest_day). `id` is the phone's: the same one again is a retry. */
export async function addWorkoutToRestDay(id: string, pick: AddPick): Promise<AddedWorkout> {
  const { data, error } = await supabase.rpc('add_workout_to_rest_day', {
    p_id: id,
    p_day: pick.day,
    p_source_kind: pick.kind,
    // The generated types miss that this is nullable: "Build my own" points at nothing.
    p_source_id: pick.sourceId as Database['public']['Functions']['add_workout_to_rest_day']['Args']['p_source_id'],
    p_name: pick.name,
  });
  if (error) throw refused('add workout', error);
  const row = addedFromRow(data);
  if (!row) throw new Error('add workout: unreadable answer');
  return row;
}

/** Takes an unstarted one off its day (also the Undo bar). Already removed is a success. */
export async function removeAddedWorkout(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_added_workout', { p_id: id });
  if (error) throw refused('remove added workout', error);
}

async function sourceCopy(me: string): Promise<Array<{ key: string; source: SwapSource }>> {
  const raw = await AsyncStorage.getItem(sourcesKey(me));
  const v: unknown = raw === null ? [] : JSON.parse(raw);
  return Array.isArray(v) ? v.flatMap((r) => fromStoredSwapSource(r) ?? []) : [];
}

// One write at a time: two sources read together must not drop each other.
let writes: Promise<void> = Promise.resolve();

/** What an added workout points at, by swapSourceKey, as last read on this phone. */
export async function readAddedSources(): Promise<Record<string, SwapSource>> {
  try {
    const me = await myUserId();
    return me ? Object.fromEntries((await sourceCopy(me)).map((s) => [s.key, s.source])) : {};
  } catch {
    return {};
  }
}

/** The workout it points at from the server, saved on the phone. Null: deleted. Throws when the server can't be reached. */
export async function fetchAddedSource(ref: PlannedSwap): Promise<SwapSource | null> {
  // Whose it is: taken before the read, which may answer after Sign out or an account switch (then nothing is saved).
  const me = await myUserId();
  const source = await readSwapSource(ref);
  if (me) {
    writes = writes.then(async () => {
      try {
        const saved = (await savedRowsOf(me)) ?? [];
        const keep = new Set(saved.flatMap((a) => (a.kind === 'blank' || a.sourceId === null ? [] : [swapSourceKey({ sourceKind: a.kind, sourceId: a.sourceId })])));
        const next = nextStoredSwapSources(await sourceCopy(me).catch(() => []), swapSourceKey(ref), source, keep, SOURCES_MAX);
        if (!isSignedInAs(me)) return;
        await AsyncStorage.setItem(sourcesKey(me), JSON.stringify(next.map((s) => toStoredSwapSource(s.source))));
      } catch {
        // Only a copy for showing (and starting) without signal.
      }
    });
  }
  return source;
}

/** Which logs this phone started from an added workout (addedToShow says why). */
export async function readStartedAdded(): Promise<StartedAdded> {
  try {
    const me = await myUserId();
    return me ? parseStarted(await AsyncStorage.getItem(startedKey(me))) : {};
  } catch {
    return {};
  }
}

export async function rememberAddedStart(addedId: string, logId: string): Promise<void> {
  try {
    const me = await myUserId();
    if (!me) return;
    const next = nextStarted(parseStarted(await AsyncStorage.getItem(startedKey(me))), addedId, logId);
    if (isSignedInAs(me)) await AsyncStorage.setItem(startedKey(me), JSON.stringify(next));
  } catch {
    // Only a guard for a rare failed link on the server.
  }
}
