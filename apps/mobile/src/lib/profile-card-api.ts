// The Community profile card: reading someone's card (get_profile_card returns only what they switched on) and the
// member's own settings (profile_cards, owner-only RLS).
import {
  billingRefusal,
  CLIENT_PAUSED_MESSAGE,
  localToday,
  parseProfileCard,
  settingsFromRow,
  settingsToRow,
  startOfWeek,
  type ProfileCardSettings,
  type ProfileCardView,
} from '@caltracker/shared';
import { reportPausedRefusal } from './access';
import { requireMyId } from './me';
import { supabase } from './supabase';

export class ProfileCardError extends Error {
  override name = 'ProfileCardError';
}

const isNetwork = (e: { message?: string } | null) => Boolean(e?.message && /network|fetch|timed? ?out|offline/i.test(e.message));

function fail(e: { message?: string; code?: string; hint?: string } | null, fallback: string): never {
  if (billingRefusal(e) === 'client_paused') {
    reportPausedRefusal();
    throw new ProfileCardError(CLIENT_PAUSED_MESSAGE);
  }
  if (isNetwork(e)) throw new ProfileCardError('You’re offline. Check your connection and try again.');
  if (e?.hint === 'shelf_not_earned') throw new ProfileCardError('Only stickers you have earned can go on your shelf.');
  throw new ProfileCardError(fallback);
}

const myId = (): Promise<string> => requireMyId(() => new ProfileCardError('You are signed out. Sign in again.'));

/** Someone's card in this community, or null when it can't be shown (left the group, blocked, not visible). */
export async function fetchProfileCard(userId: string, communityId: string): Promise<ProfileCardView | null> {
  const { data, error } = await supabase.rpc('get_profile_card', { p_user_id: userId, p_community_id: communityId });
  if (error) fail(error, 'Couldn’t load this card.');
  return parseProfileCard(data, startOfWeek(localToday()));
}

/** My own settings (all off until I change something). */
export async function loadMyCardSettings(): Promise<ProfileCardSettings> {
  const { data, error } = await supabase
    .from('profile_cards')
    .select('bio, shelf, show_member_since, show_streak, show_workouts, show_stickers, show_bio, show_shelf')
    .eq('user_id', await myId())
    .maybeSingle();
  if (error) fail(error, 'Couldn’t load your card.');
  return settingsFromRow(data);
}

/** Saves all my settings at once (each switch saves at once; the bio when typing pauses). */
export async function saveMyCardSettings(settings: ProfileCardSettings): Promise<void> {
  const { error } = await supabase.from('profile_cards').upsert({ user_id: await myId(), ...settingsToRow(settings) });
  if (error) fail(error, 'Couldn’t save your card. Please try again.');
}
