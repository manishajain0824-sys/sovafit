// "Your <year>": reads the client's own finished workouts (the year and everything before it, for the personal-best
// baselines) and stickers, works the recap out on the phone (packages/shared progress/year-recap) and keeps the result
// on the phone, so it opens with no signal. Reads go through RLS: a client sees only their own rows. Nothing is
// written to the server and nothing is uploaded. The goal for next year lives on this phone only.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LOG_TREE_SELECT,
  logRowToDoc,
  parseRecapGoal,
  parseYearRecap,
  safeTimeZone,
  yearRecap,
  type LogTreeRow,
  type WorkoutLogDoc,
  type YearRecap,
} from '@caltracker/shared';
import { fetchAlbum } from './album-api';
import { deviceZone } from './progress-hub-api';
import { supabase } from './supabase';

const PAGE = 500;
/** A safety stop: 20,000 workouts is decades of training. */
const MAX_PAGES = 40;

export const yearRecapKey = (userId: string, workspaceId: string, year: number) => `caltracker.yearRecap.${userId}.${workspaceId}.${year}`;
/** The last year the recap was offered to this account (the offer shows once a year). */
export const recapOfferedKey = (userId: string) => `caltracker.yearRecapOffered.${userId}`;
/** The client's goal for a year: this phone only; Sign out forgets it (under the app prefix). */
export const recapGoalKey = (userId: string, year: number) => `caltracker.yearGoal.${userId}.${year}`;

export async function readCachedRecap(userId: string, workspaceId: string, year: number): Promise<YearRecap | null> {
  try {
    const raw = await AsyncStorage.getItem(yearRecapKey(userId, workspaceId, year));
    const r = raw === null ? null : parseYearRecap(JSON.parse(raw));
    return r?.year === year ? r : null;
  } catch {
    return null;
  }
}

/** The recap for `year`, or null when the client finished no workout in it. Throws when the server can't be reached. */
export async function fetchRecap(userId: string, workspaceId: string, year: number): Promise<YearRecap | null> {
  // Past the last local day of the year in every zone (UTC+14); the shared code keeps only the year's local days.
  const until = `${year + 1}-01-01T14:00:00Z`;
  const logs: WorkoutLogDoc[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await supabase
      .from('workout_logs')
      .select(LOG_TREE_SELECT)
      .eq('client_id', userId)
      .eq('workspace_id', workspaceId)
      .eq('status', 'completed')
      .lt('finished_at', until)
      .order('finished_at', { ascending: true })
      .order('id', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (res.error) throw new Error(`workout_logs: ${res.error.message}`);
    // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
    const rows = res.data as unknown as LogTreeRow[];
    logs.push(...rows.map(logRowToDoc));
    if (rows.length < PAGE) break;
  }
  const album = await fetchAlbum(userId, workspaceId);
  const recap = yearRecap({
    year,
    timeZone: safeTimeZone(deviceZone()),
    logs,
    stickers: album.awards.map((a) => ({ key: a.key, shiny: a.shiny, firstEarnedAt: a.firstEarnedAt })),
    muscles: await primaryMuscles(logs),
  });
  // The copy on the phone is a convenience: never fail the recap over it.
  if (recap) void AsyncStorage.setItem(yearRecapKey(userId, workspaceId, year), JSON.stringify(recap)).catch(() => undefined);
  return recap;
}

const ID_CHUNK = 150;

/** Each exercise's first primary muscle, for the muscle split. Only one stage uses it: never worth failing the recap over. */
async function primaryMuscles(logs: readonly WorkoutLogDoc[]): Promise<Record<string, string | null>> {
  const ids = [...new Set(logs.flatMap((l) => l.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))))];
  const out: Record<string, string | null> = {};
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const res = await supabase.from('exercises').select('id, primary_muscles').in('id', ids.slice(i, i + ID_CHUNK));
    if (res.error) return {};
    for (const e of res.data) out[e.id] = e.primary_muscles[0] ?? null;
  }
  return out;
}

/** Workouts finished since 1 January (this phone's midnight), for the goal bar; null when it can't be read. */
export async function countDoneSince(userId: string, workspaceId: string, year: number): Promise<number | null> {
  const res = await supabase
    .from('workout_logs')
    .select('id')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .eq('status', 'completed')
    .gte('started_at', new Date(year, 0, 1).toISOString());
  return res.error ? null : res.data.length;
}

export async function readOfferedYear(userId: string): Promise<number | null> {
  const raw = await AsyncStorage.getItem(recapOfferedKey(userId));
  const n = raw === null ? null : Number(raw);
  return n !== null && Number.isInteger(n) ? n : null;
}

export async function saveOfferedYear(userId: string, year: number): Promise<void> {
  await AsyncStorage.setItem(recapOfferedKey(userId), String(year));
}

export async function readGoal(userId: string, year: number): Promise<{ year: number; workouts: number } | null> {
  try {
    const raw = await AsyncStorage.getItem(recapGoalKey(userId, year));
    const g = raw === null ? null : parseRecapGoal(JSON.parse(raw));
    return g?.year === year ? g : null;
  } catch {
    return null;
  }
}

export async function saveGoal(userId: string, year: number, workouts: number): Promise<void> {
  await AsyncStorage.setItem(recapGoalKey(userId, year), JSON.stringify({ year, workouts }));
}

/** The story's mute choice, remembered on this phone. */
export const recapMutedKey = (userId: string) => `caltracker.yearRecapMuted.${userId}`;

export async function readMuted(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(recapMutedKey(userId))) === '1';
  } catch {
    return false;
  }
}

export async function saveMuted(userId: string, muted: boolean): Promise<void> {
  await AsyncStorage.setItem(recapMutedKey(userId), muted ? '1' : '0');
}

/** The year's trail card was shared to the community from this phone (so the button can't post it twice). */
export const recapSharedKey = (userId: string, year: number) => `caltracker.yearRecapShared.${userId}.${year}`;

export async function readShared(userId: string, year: number): Promise<boolean> {
  return (await AsyncStorage.getItem(recapSharedKey(userId, year)).catch(() => null)) === '1';
}

export async function saveShared(userId: string, year: number): Promise<void> {
  await AsyncStorage.setItem(recapSharedKey(userId, year), '1');
}
