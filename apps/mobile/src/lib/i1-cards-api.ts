// Which I1 cards the coach has switched on for me. Clients cannot read automation_settings (coach-only RLS), so this
// asks the server (rpc my_i1_card_switches). Until that exists on the server, or on any failure, nothing shows.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { IsoDate } from '@caltracker/shared';
import { hideForToday, i1HiddenKey, NO_SWITCHES, parseHidden, type I1CardId, type I1Switches } from './i1-cards-logic';
import { supabase } from './supabase';

type SwitchRpc = (name: string) => PromiseLike<{ data: unknown; error: unknown }>;

export async function fetchI1Switches(): Promise<I1Switches> {
  try {
    const { data, error } = await (supabase.rpc as unknown as SwitchRpc)('my_i1_card_switches');
    if (error || !data || typeof data !== 'object') return NO_SWITCHES;
    const d = data as { protein_ideas?: unknown; training_day?: unknown };
    return { proteinIdeas: d.protein_ideas === true, trainingDay: d.training_day === true };
  } catch {
    return NO_SWITCHES;
  }
}

export async function readI1Hidden(userId: string, today: IsoDate): Promise<I1CardId[]> {
  try {
    return parseHidden(await AsyncStorage.getItem(i1HiddenKey(userId)), today);
  } catch {
    return [];
  }
}

export async function writeI1Hidden(userId: string, current: readonly I1CardId[], card: I1CardId, today: IsoDate): Promise<I1CardId[]> {
  const next = hideForToday(current, card, today);
  try {
    await AsyncStorage.setItem(i1HiddenKey(userId), JSON.stringify(next));
  } catch {
    // hidden for this session only
  }
  return next.cards;
}
