// What the Zoo tab shows, worked out from the client's sticker rows and stats. Presentation only (no network, no
// React), so it is unit tested. The rules (catalogue, requirements, journey) come from @caltracker/shared.
import {
  STICKERS,
  landmarkJourney,
  stickerShown,
  formatLogVolume,
  formatMultiple,
  liveStreak,
  streakWords,
  type LegendRequirement,
  type StickerDef,
  type Units,
} from '@caltracker/shared';

export type AlbumAward = { key: string; count: number; shiny: boolean; firstEarnedAt: string };
export type AlbumStats = {
  workouts: number;
  /** The streak as of the client's last awarded workout; see streakWeek. */
  streak: number;
  /** The Monday of the streak's last week (client_stats.streak_week), or null. */
  streakWeek: string | null;
  bestStreak: number;
  journeyWeek: number;
  prCount: number;
  lifetimeVolumeKg: number;
};
export type AlbumData = { awards: AlbumAward[]; stats: AlbumStats | null };

export type AlbumItem = {
  key: string;
  name: string;
  fact: string;
  kind: StickerDef['kind'];
  owned: boolean;
  count: number;
  shiny: boolean;
  /** "×3" when owned, else null. */
  badge: string | null;
  firstEarnedAt: string | null;
  /** What unlocks a locked rare find or Legend ("12-week streak", "100 workouts · you're at 42"); null otherwise. */
  requirement: string | null;
  /** The tag on the sticker: the copper DINO or the gold LEGEND (also set 2's gold ones); null for the others. */
  tag: 'dino' | 'legend' | null;
};

export type AlbumModel = {
  journey: {
    streak: number;
    title: string;
    /** Under the title when no streak is running: a new journey, never a lost streak (null while one runs). */
    line: string | null;
    dots: { week: number; key: string; reached: boolean }[];
    next: { key: string; name: string; week: number } | null;
    nextLabel: string;
    collected: AlbumItem[];
  };
  animals: { title: string; items: AlbumItem[] };
  /** The dinosaurs on the weight ladder; null while the new stickers are off (see albumModel). */
  dinos: { title: string; items: AlbumItem[] } | null;
  rare: { title: string; items: AlbumItem[] };
  /** The gold Legends; null while the new stickers are off. */
  legends: { title: string; items: AlbumItem[] } | null;
  drops: AlbumItem[];
  /**
   * Sticker set 2's milestone, personal-best, first and seasonal stickers; null while set 2 is off (unless one is
   * owned). Its light animals join the Animals and its landmarks the journey.
   */
  moments: { title: string; items: AlbumItem[] } | null;
};

/** How a set-2 sticker is earned, for its locked tile ("Workout #20", "First drop set"). */
const SET2_HOW: Record<string, string> = {
  waterfall: 'First drop set',
  'otter-pair': 'First superset',
  'oxpecker-and-rhino': 'First session your coach logs with you',
  sova: 'First workout started after 9 pm',
  'new-year-fireworks': 'A workout in New Year week',
  'lunar-new-year-lantern': 'A workout in Lunar New Year week',
  'halloween-bat': 'A workout in Halloween week',
  'diwali-diya': 'A workout in Diwali week',
  'thanksgiving-turkey': 'A workout in Thanksgiving week',
  'winter-solstice-snowman': 'A workout in the week of the winter solstice',
};

/** The locked-tile line of a set-2 sticker; null for the others. */
export function set2HowText(def: StickerDef): string | null {
  if (def.kind === 'milestone' && def.requirement?.kind === 'workouts') return `Workout #${def.requirement.value}`;
  if (def.kind === 'pr' && def.requirement?.kind === 'prs') {
    return def.requirement.value === 1 ? 'Your first personal best' : `Personal best #${def.requirement.value}`;
  }
  return SET2_HOW[def.key] ?? null;
}

const byKey = new Map(STICKERS.map((s) => [s.key, s]));

const clock = (hour: number) => (hour === 0 ? '12 am' : hour < 12 ? `${hour} am` : hour === 12 ? '12 pm' : `${hour - 12} pm`);

export function requirementText(req: LegendRequirement, units: Units): string {
  switch (req.kind) {
    case 'workouts':
      return `${req.value} workouts`;
    case 'streak':
      return `${req.value}-week streak`;
    case 'prs':
      return `${req.value} personal bests`;
    case 'volume':
      return formatLogVolume(req.value, units);
    case 'comeback':
      return `Back after ${req.days}+ days off`;
    case 'winter':
      return `${req.value} workouts in one winter`;
    case 'early':
      return `${req.value} workouts before ${clock(req.hour)}`;
    case 'late':
      return `${req.value} workouts after ${clock(req.hour)}`;
    case 'prsInOneWorkout':
      return `Bests on ${req.value} exercises in one workout`;
    case 'luck':
      return `1-in-${req.oneIn} lucky find`;
  }
}

/**
 * "you're at 42" for a Legend counted in the stats the phone has (workouts, streak, bests, volume); else null. Once the
 * count is reached it comes with an award (past history counts), so it says "comes with your next workout".
 */
function legendProgressText(req: LegendRequirement, stats: AlbumStats | null, streak: number, units: Units): string | null {
  if (!stats) return null;
  const at = (n: number, target: number, shown: string) => (n >= target ? 'comes with your next workout' : `you're at ${shown}`);
  switch (req.kind) {
    case 'workouts':
      return at(stats.workouts, req.value, String(stats.workouts));
    case 'streak': {
      const best = Math.max(streak, stats.bestStreak);
      return at(best, req.value, String(best));
    }
    case 'prs':
      return at(stats.prCount, req.value, String(stats.prCount));
    case 'volume':
      return at(stats.lifetimeVolumeKg, req.value, formatLogVolume(stats.lifetimeVolumeKg, units).replace(/ lifted$/, ''));
    default:
      return null;
  }
}

/**
 * `currentWeek` is this week's Monday on the phone: the stored streak is shown as it stands now (0 once a whole week
 * went by without a workout). Without it the stored streak is shown as is.
 */
export function albumModel(
  awards: readonly AlbumAward[],
  stats: AlbumStats | null,
  units: Units = 'kg',
  currentWeek?: string,
  /** The streak from the shared progressFacts (the same one Today and Progress show); else worked out from `stats`. */
  streakNow?: number,
  /**
   * Whether the server grants the dinosaurs and Legends yet (useNewStickers). Off: their sections are hidden (and
   * dinosaurs aren't counted as animals) unless the client somehow owns one.
   */
  newStickers = false,
  /** Whether sticker set 2 is granted yet (useStickerSet2). Off: none of it shows unless owned. */
  set2 = false,
): AlbumModel {
  const owned = new Map(awards.filter((a) => byKey.has(a.key)).map((a) => [a.key, a]));
  const streak = streakNow ?? (!stats ? 0 : currentWeek ? liveStreak(stats.streak, stats.streakWeek, currentWeek) : stats.streak);
  const item = (def: StickerDef): AlbumItem => {
    const a = owned.get(def.key);
    const how = set2HowText(def);
    const needs = a ? null : how ?? (def.requirement ? requirementText(def.requirement, units) : null);
    const progress = needs && def.kind === 'legend' && def.requirement ? legendProgressText(def.requirement, stats, streak, units) : null;
    return {
      key: def.key,
      name: def.name,
      fact: def.fact,
      kind: def.kind,
      owned: a !== undefined,
      count: a?.count ?? 0,
      shiny: a?.shiny ?? false,
      badge: a ? `×${a.count}` : null,
      firstEarnedAt: a?.firstEarnedAt ?? null,
      requirement: needs && progress ? `${needs} · ${progress}` : needs,
      tag: def.kind === 'legend' || def.gold === true ? 'legend' : def.tier === 'dino' ? 'dino' : null,
    };
  };
  // Set 2's stickers only once it is on (or one is owned); the dinosaurs and Legends keep their own rule below.
  const visible = (s: StickerDef) => s.set !== 2 || stickerShown(s, newStickers, set2) || owned.has(s.key);
  const ofKind = (kind: StickerDef['kind']) => STICKERS.filter((s) => s.kind === kind && visible(s));

  const ladder = ofKind('ladder')
    .slice()
    .sort((a, b) => (a.weightKg ?? 0) - (b.weightKg ?? 0));
  const animals = ladder.filter((s) => s.tier !== 'dino').map(item);
  const dinoItems = ladder.filter((s) => s.tier === 'dino').map(item);
  const rare = ofKind('rare').map(item);
  const legendItems = ofKind('legend').map(item);
  const show = (items: AlbumItem[]) => newStickers || items.some((i) => i.owned);
  const counted = (items: AlbumItem[]) => `${items.filter((i) => i.owned).length} of ${items.length}`;
  const words = streakWords({ current: streak, best: stats?.bestStreak ?? 0 }, (stats?.workouts ?? 0) > 0 || owned.size > 0);
  const journey = landmarkJourney(set2 || landmarkJourney(true).some((s) => s.week > 52 && owned.has(s.key)));
  const next = journey.find((s) => s.week > streak) ?? null;
  const momentItems = STICKERS.filter((s) => ['milestone', 'pr', 'first', 'seasonal'].includes(s.kind) && visible(s)).map(item);

  return {
    journey: {
      streak,
      title: streak > 0 ? `🔥 ${streak}-week streak` : words.title,
      line: words.line,
      dots: journey.map((s) => ({ ...s, reached: s.week <= streak })),
      next: next ? { key: next.key, name: byKey.get(next.key)?.name ?? next.key, week: next.week } : null,
      nextLabel: next ? `next: ${byKey.get(next.key)?.name ?? next.key}` : 'every landmark collected',
      collected: journey.filter((s) => owned.has(s.key)).map((s) => item(byKey.get(s.key) as StickerDef)),
    },
    animals: {
      title: `${animals.filter((a) => a.owned).length} of ${animals.length} · Shiny ${animals.filter((a) => a.shiny).length} / ${animals.length}`,
      items: animals,
    },
    dinos: show(dinoItems)
      ? { title: `${counted(dinoItems)} · Shiny ${dinoItems.filter((a) => a.shiny).length} / ${dinoItems.length}`, items: dinoItems }
      : null,
    rare: { title: counted(rare), items: rare },
    legends: show(legendItems) ? { title: counted(legendItems), items: legendItems } : null,
    drops: ofKind('drop').map(item),
    moments: momentItems.length > 0 ? { title: counted(momentItems), items: momentItems } : null,
  };
}

// ---- the copy kept on the phone ------------------------------------------------------------------------

/** Every saved copy of this user's book starts with this. */
export const albumCachePrefix = (userId: string) => `caltracker.album.${userId}`;
/** One saved copy per user and coach: a client who joins a new coach starts a fresh book there. */
export const albumCacheKey = (userId: string, workspaceId: string) => `${albumCachePrefix(userId)}.${workspaceId}`;

const isAward = (v: unknown): v is AlbumAward => {
  if (typeof v !== 'object' || v === null) return false;
  const a = v as Record<string, unknown>;
  return (
    typeof a.key === 'string' &&
    typeof a.count === 'number' &&
    typeof a.shiny === 'boolean' &&
    typeof a.firstEarnedAt === 'string'
  );
};

/** The saved album, or null when there is none or it is unreadable. */
export function parseAlbumCache(raw: string | null): AlbumData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { awards?: unknown; stats?: unknown };
    if (!Array.isArray(v.awards) || !v.awards.every(isAward)) return null;
    const s = v.stats;
    const stats =
      typeof s === 'object' && s !== null && typeof (s as AlbumStats).streak === 'number'
        ? { ...(s as AlbumStats), streakWeek: typeof (s as AlbumStats).streakWeek === 'string' ? (s as AlbumStats).streakWeek : null }
        : null;
    return { awards: v.awards, stats };
  } catch {
    return null;
  }
}

/** "5 Nov 2026" in the phone's locale. */
export function formatEarned(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The summary's sticker line: "5,320 kg is about 12 polar bears." (or "less than 1 …"). The multiple is the award's
 * own (the workout's weight ÷ the animal's weight, the same maths as the reveal and the share card).
 */
export function stickerSentence(volumeKg: number, units: Units, multiple: number, animalName: string): string {
  const lifted = formatLogVolume(volumeKg, units).replace(/ lifted$/, '');
  const amount = formatMultiple(multiple, animalName);
  const words = amount.startsWith('<') ? `less than ${amount.slice(2)}` : `about ${amount.replace(/^≈\s*/, '')}`;
  return `${lifted} is ${words.toLowerCase()}.`;
}

/** The share card's lines: "3,175 lb ≈ 1.2 Giraffes" for a workout's animal, or the sticker's own fact for one in the book. */
export function workoutShareLine(volumeKg: number, units: Units, multiple: number, animalName: string): string {
  const lifted = formatLogVolume(volumeKg, units).replace(/ lifted$/, '');
  return `${lifted} ${formatMultiple(multiple, animalName)}`;
}
