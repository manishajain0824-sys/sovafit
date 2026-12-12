// The Community profile card (owner-approved mockup, 8 Dec 2026). The server (get_profile_card) returns only the fields
// a member switched on; these shape them for the sheet and the edit screen. Never on the card: weight, body fat,
// Apple Health, pain flags, coach notes, Instagram.
import { liveStreak } from '../awards/streak';
import type { IsoDate } from '../dates/dates';

export const PROFILE_CARD_BIO_MAX = 80;
export const PROFILE_CARD_SHELF_MAX = 6;
export const SHELF_FULL_MESSAGE = 'Your shelf holds 6. Tap one to remove it first.';

/** The member's own settings, as stored in profile_cards. */
export type ProfileCardSettings = {
  bio: string;
  shelf: string[];
  showMemberSince: boolean;
  showStreak: boolean;
  showWorkouts: boolean;
  showStickers: boolean;
  showBio: boolean;
  showShelf: boolean;
};

export type ProfileCardSwitch = 'showMemberSince' | 'showStreak' | 'showWorkouts' | 'showStickers' | 'showShelf' | 'showBio';

/** New members show only their name and photo. */
export const DEFAULT_PROFILE_CARD: ProfileCardSettings = {
  bio: '',
  shelf: [],
  showMemberSince: false,
  showStreak: false,
  showWorkouts: false,
  showStickers: false,
  showBio: false,
  showShelf: false,
};

/** The switches on the edit screen, in order. */
export const PROFILE_CARD_SWITCHES: ReadonlyArray<{ key: ProfileCardSwitch; label: string }> = [
  { key: 'showMemberSince', label: 'Member since' },
  { key: 'showStreak', label: 'Current streak' },
  { key: 'showWorkouts', label: 'Total workouts' },
  { key: 'showStickers', label: 'Stickers discovered' },
  { key: 'showShelf', label: 'Sticker shelf' },
  { key: 'showBio', label: 'Bio' },
];

/** The column each setting is stored in. */
export const PROFILE_CARD_COLUMNS = {
  bio: 'bio',
  shelf: 'shelf',
  showMemberSince: 'show_member_since',
  showStreak: 'show_streak',
  showWorkouts: 'show_workouts',
  showStickers: 'show_stickers',
  showBio: 'show_bio',
  showShelf: 'show_shelf',
} as const satisfies Record<keyof ProfileCardSettings, string>;

type SettingsRow = { [K in keyof typeof PROFILE_CARD_COLUMNS as (typeof PROFILE_CARD_COLUMNS)[K]]: ProfileCardSettings[K] };

export function settingsFromRow(row: Partial<SettingsRow> | null | undefined): ProfileCardSettings {
  if (!row) return { ...DEFAULT_PROFILE_CARD, shelf: [] };
  const out = { ...DEFAULT_PROFILE_CARD, shelf: [] as string[] };
  for (const [key, column] of Object.entries(PROFILE_CARD_COLUMNS) as [keyof ProfileCardSettings, keyof SettingsRow][]) {
    const v = row[column];
    if (key === 'bio') out.bio = typeof v === 'string' ? v : '';
    else if (key === 'shelf') out.shelf = Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
    else out[key] = v === true;
  }
  return out;
}

export function settingsToRow(s: ProfileCardSettings): SettingsRow {
  return {
    bio: s.bio,
    shelf: s.shelf,
    show_member_since: s.showMemberSince,
    show_streak: s.showStreak,
    show_workouts: s.showWorkouts,
    show_stickers: s.showStickers,
    show_bio: s.showBio,
    show_shelf: s.showShelf,
  };
}

/** One line: line breaks become spaces (a paste can carry them). The length cap is the text field's. */
export function cleanBio(bio: string): string {
  return bio.replace(/[\r\n]+/g, ' ');
}

/** Why the bio can't be saved, or null. Mirrors the database check. */
export function bioProblem(bio: string): string | null {
  if (bio.length > PROFILE_CARD_BIO_MAX) return `Keep it to ${PROFILE_CARD_BIO_MAX} characters.`;
  if (/[\r\n]/.test(bio)) return 'Keep it to one line.';
  if (/(https?:\/\/|www\.)/i.test(bio)) return 'Links can’t go in your bio.';
  return null;
}

/** Tap a sticker in the picker: removes it, or adds it at the end unless the shelf is full. */
export function toggleShelf(shelf: readonly string[], key: string): { shelf: string[]; full: boolean } {
  if (shelf.includes(key)) return { shelf: shelf.filter((k) => k !== key), full: false };
  if (shelf.length >= PROFILE_CARD_SHELF_MAX) return { shelf: [...shelf], full: true };
  return { shelf: [...shelf, key], full: false };
}

/** Drops shelf stickers no longer earned (kept in order). */
export function earnedShelf(shelf: readonly string[], earned: ReadonlySet<string>): string[] {
  return shelf.filter((k) => earned.has(k));
}

/** A card as the sheet shows it. Every optional field is absent unless the member switched it on. */
export type ProfileCardView = {
  userId: string;
  name: string;
  avatarPath: string | null;
  isCoach: boolean;
  memberSince?: string;
  /** Weeks in a row, as it stands now (liveStreak). */
  streak?: number;
  workouts?: number;
  stickersDiscovered?: number;
  bio?: string;
  shelf?: { key: string; shiny: boolean }[];
};

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

/** Reads get_profile_card's JSON. `currentWeek` is this week's Monday (startOfWeek(localToday())). Null: no card. */
export function parseProfileCard(raw: unknown, currentWeek: IsoDate): ProfileCardView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const userId = str(r.user_id);
  if (!userId) return null;
  const name = [str(r.first_name), str(r.last_name)].filter(Boolean).join(' ').trim() || 'Member';
  const view: ProfileCardView = { userId, name, avatarPath: str(r.avatar_path) ?? null, isCoach: r.is_coach === true };
  const since = str(r.member_since);
  if (since) view.memberSince = since;
  const streak = num(r.streak);
  if (streak !== undefined) {
    const week = typeof r.streak_week === 'string' ? (r.streak_week.slice(0, 10)) : null;
    view.streak = liveStreak(streak, week, currentWeek);
  }
  const workouts = num(r.workouts);
  if (workouts !== undefined) view.workouts = workouts;
  const stickers = num(r.stickers_discovered);
  if (stickers !== undefined) view.stickersDiscovered = stickers;
  const bio = str(r.bio);
  if (bio) view.bio = bio;
  if (Array.isArray(r.shelf)) {
    const shelf = r.shelf
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as Record<string, unknown>).key === 'string')
      .slice(0, PROFILE_CARD_SHELF_MAX)
      .map((s) => ({ key: s.key as string, shiny: s.shiny === true }));
    if (shelf.length > 0) view.shelf = shelf;
  }
  return view;
}

/** True when the card shows nothing beyond name and photo. */
export function isBareCard(card: ProfileCardView): boolean {
  return (
    card.memberSince === undefined &&
    card.streak === undefined &&
    card.workouts === undefined &&
    card.stickersDiscovered === undefined &&
    card.bio === undefined &&
    card.shelf === undefined
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Member since March 2026" (the month in the viewer's time zone). */
export function memberSinceLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `Member since ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** The small caption under a stat's number. */
export const STREAK_CAPTION = 'week streak';
export const workoutsCaption = (n: number) => (n === 1 ? 'workout' : 'workouts');
export const stickersCaption = (n: number) => (n === 1 ? 'sticker discovered' : 'stickers discovered');

/** "23 stickers discovered" (the owner's call: no "of" total). */
export function stickersDiscoveredLabel(n: number): string {
  return `${n} ${stickersCaption(n)}`;
}

/** "5 weeks" / "1 week". */
export function cardStreakLabel(weeks: number): string {
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
}

/** "4 of 6 picked". */
export function shelfPickedLabel(n: number): string {
  return `${n} of ${PROFILE_CARD_SHELF_MAX} picked`;
}
