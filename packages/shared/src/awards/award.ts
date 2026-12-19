import type { WorkoutLogDoc } from '../logs/schema';
import type { ShareExercise, ShareSummary } from '../community/share-summary';
import { pickBonus } from './bonus';
import type { Bonus, QueuedBonus } from './bonus';
import { completedSetCount, logVolumeKg } from '../logs/summary';
import { STICKERS } from './catalogue';
import type { StickerDef } from './catalogue';
import { journeyStep } from './streak';
import { instantMs, isQualifying, pickLadderAnimal } from './ladder';
import { newLegends, NO_LEGEND_STATS } from './legends';
import type { LegendStats } from './legends';
import { detectPrs } from './prs';
import type { PersonalRecord } from './prs';
import { newRareFinds } from './rare';
import type { ClientStats } from './rare';
import { DROP_CHANCE, DROP_CHANCE_BEFORE_ONE_STICKER, rollDrop, rollShiny } from './rolls';
import type { Rng } from './rolls';
import {
  SET2_KEYS,
  firstsEarned,
  isLightAnimal,
  milestoneCount,
  milestoneSticker,
  pickLightAnimal,
  prStickersCrossed,
  seasonalEarned,
} from './set2';
import type { SeasonHit } from './set2';

export type AwardInput = {
  log: WorkoutLogDoc;
  owned: Map<string, { count: number; shiny: boolean }>;
  prHistory: PersonalRecord[];
  firstLogOfExercise: ReadonlySet<string>;
  statsBefore: ClientStats;
  statsAfter: ClientStats;
  rng: Rng;
  /** The ladder animals awarded for logs finished before this one, oldest first (ladderHistoryBefore). */
  ladderHistory: readonly string[];
  /** The animal already stored for this log: a workout keeps it forever, whatever the volume becomes. */
  keepLadder?: string | null;
  /** The client's bonuses still waiting to be given (award_bonus_queue). None: an empty queue. */
  bonusQueue?: readonly QueuedBonus[];
  /** The history counts the special Legends need, up to and including this log (awardContext works them out). */
  legendStats?: LegendStats;
  /**
   * Whether the dinosaurs and Legends can be given (award_inputs' new_stickers: every phone in use knows them).
   * Off: the ladder is the 30 animals only, no Legend is earned and a waiting Legend stays in the queue.
   */
  newStickers?: boolean;
  /**
   * When the one-sticker rule starts (see oneStickerRule; award_inputs sends app_config.one_sticker_from once every phone
   * in use has the reveal fix): a workout finished at or after it gives its ladder animal or one bonus sticker, never
   * both. Null or missing: the old rule. Only a first award reads it: a re-award follows `stored.oneSticker`.
   */
  oneStickerFrom?: string | null;
  /** The award already stored for this log (a coach correction or a re-finish). Null or missing: a first award. */
  stored?: AwardResult | null;
  /**
   * Whether sticker set 2 can be given (award_inputs' sticker_set2: every phone in use has its art). Off: no light
   * animal, no milestone/PR/first/seasonal sticker, the journey ends at week 52, and waiting set-2 bonuses stay queued.
   */
  stickerSet2?: boolean;
  /** The client's time zone (awardContext's safe one), for the Sova owl and the seasonal windows. Missing: UTC. */
  timeZone?: string;
  /** Whether the coach logged this workout in an in-person session (award_inputs' log.coach_logged). */
  coachLogged?: boolean;
  /** The seasonal stickers the client's stored awards gave, with their season year (award_inputs' season_awards). */
  seasonsEarned?: readonly SeasonHit[];
};

export type AwardResult = {
  /**
   * The workout's ladder sticker. A light animal (sticker set 2, too light for the volume ladder) has multiple 1 and
   * `sets`, the completed sets it was picked by.
   */
  ladder: { key: string; multiple: number; isNew: boolean; count: number; shiny: boolean; sets?: number } | null;
  drop: string | null;
  rare: string[];
  landmarks: string[];
  /** The Legend this workout gives (one at most, like `rare`). Awards stored before 2026-11-24 have none. */
  legends?: string[];
  milestone: number | null;
  prs: PersonalRecord[];
  /**
   * The workout's volume (logVolumeKg) when it was awarded, to 3 decimals. Stored with the award so a shared workout
   * card can say how much was lifted without the database adding anything up. Awards stored before 2026-11-07 have
   * none.
   */
  volumeKg?: number;
  /**
   * The Workout Summary as the client saw it (headline counts and total), for a shared workout card (shareSummary).
   * Added by award-workout; awards stored before 2026-12-20 have none.
   */
  summary?: ShareSummary;
  /** The exercises of that summary, best set this time and last time. Kept apart so a card can leave them out. */
  summaryExercises?: ShareExercise[];
  /**
   * True when the one-sticker rule applied at this workout's first award (2026-11-28): it gave its animal or one bonus
   * sticker, never both. A correction or re-finish follows this, never the cutoff as it is now, so moving or clearing
   * the cutoff can never add a skipped animal. Missing: the old rule.
   */
  oneSticker?: boolean;
  /**
   * Sticker set 2's bonus sticker this workout gives: a milestone's (with `milestone`), a PR count's, a first's or a
   * seasonal one. One key at most. Missing: none (every award before set 2).
   */
  specials?: string[];
  /** The season year of the seasonal sticker in `specials` (once per year). */
  seasonYear?: number;
};

/** The award, plus what it does to the client's bonus queue (see bonus.ts). */
export type AwardPlan = {
  award: AwardResult;
  /** The queue row this award hands out, to remove; null when the bonus (if any) was earned by this workout. */
  fromQueue: string | null;
  /** Bonuses this workout earned but does not give, highest priority first: added to the queue. */
  enqueue: Bonus[];
  /** Queue rows no longer due (already owned): removed. */
  discard: string[];
};

/**
 * Whether a workout finished at `finishedAt` gets at most one sticker (product owner, 2026-11-28): it was finished at or
 * after the cutoff `from` (app_config.one_sticker_from). No cutoff, or no finish time: the old rule.
 */
export function oneStickerRule(finishedAt: string | null | undefined, from: string | null | undefined): boolean {
  if (!from || !finishedAt) return false;
  const cutoff = instantMs(from);
  const finished = instantMs(finishedAt);
  return Number.isFinite(cutoff) && Number.isFinite(finished) && finished >= cutoff;
}

/**
 * The bonus stickers an award gives (a drop, a rare find, a landmark, a Legend, a set-2 special): everything but the
 * animal and the milestone count.
 */
export function awardBonusStickers(r: AwardResult): string[] {
  return [...(r.drop ? [r.drop] : []), ...r.rare, ...r.landmarks, ...(r.legends ?? []), ...(r.specials ?? [])];
}

const BY_KEY = new Map(STICKERS.map((s) => [s.key, s]));
const SPECIAL_KINDS = new Set<Bonus['kind']>(['milestone', 'pr', 'first', 'seasonal']);
const SET2_BONUS_KINDS = new Set<Bonus['kind']>(['pr', 'first', 'seasonal']);
/** A waiting bonus of sticker set 2 (it stays queued while the set is off). */
const isSet2Bonus = (b: Bonus) => SET2_BONUS_KINDS.has(b.kind) || (b.key !== null && SET2_KEYS.has(b.key));
/** Whether a bonus is a sticker (so it takes the animal's place under the one-sticker rule). */
const isSticker = (b: Bonus | null): boolean => b !== null && (b.kind !== 'milestone' || b.key !== null);

/**
 * What a finished workout earns. At most one bonus is given, in BONUS_PRIORITY order (milestone, seasonal, PR count,
 * Legend, first, streak landmark, rare find, then random drop; a waiting one counts too, see pickBonus), and a drop is
 * only rolled when there is nothing else to give. A milestone is a sticker only when it carries one (set 2's counts);
 * #1, #10, #50 and #100, or any milestone while set 2 is off, is just the celebration.
 *
 * One sticker per workout (product owner, 2026-11-28), for a workout finished at or after `oneStickerFrom`: a bonus
 * sticker (earned now or waiting) or a drop takes the place of the ladder animal, so the workout gives one or the other
 * (the animal with a milestone). A skipped animal is not awarded: it is not in the ladder history, so the next workout
 * picks from the animals as if this one had none. A correction or re-finish keeps what the workout was first given:
 * the animal if it had one, none if a bonus took its place (and an animal only if it had neither).
 * Workouts finished before the cutoff keep the old rule: the ladder animal always, plus at most one bonus. The award
 * records `oneSticker: true` when the rule applied, and a re-award follows that record, not the cutoff.
 *
 * The stored result keeps its shape: `rare` and `landmarks` hold one key at most, and `ladder` may be null.
 */
export function planAward(i: AwardInput): AwardPlan {
  const qualifying = isQualifying(i.log);
  const ownedKeys = new Set(i.owned.keys());
  // A re-award keeps the rule of the workout's first award, whatever the cutoff is now.
  const oneSticker = i.stored ? i.stored.oneSticker === true : oneStickerRule(i.log.finishedAt, i.oneStickerFrom);

  const volumeKg = logVolumeKg(i.log);
  const newStickers = i.newStickers === true;
  const set2 = i.stickerSet2 === true;
  const timeZone = i.timeZone ?? 'UTC';
  const completedSets = completedSetCount(i.log);
  // The volume animal; under the lightest one (set 2 on), a light animal picked by completed sets. A stored light
  // animal is kept forever like any other, whatever the volume or the gate is now.
  const ladderSticker = (): { sticker: StickerDef; multiple: number; sets?: number } | null => {
    const kept = isLightAnimal(i.keepLadder) ? BY_KEY.get(i.keepLadder as string) : undefined;
    if (kept) return { sticker: kept, multiple: 1, sets: completedSets };
    const animal = pickLadderAnimal(volumeKg, i.ladderHistory, i.log.id, i.keepLadder, newStickers);
    if (animal) return animal;
    const light = set2 ? pickLightAnimal(completedSets, i.ladderHistory, i.log.id) : null;
    return light ? { sticker: light, multiple: 1, sets: completedSets } : null;
  };
  const pickLadder = (): AwardResult['ladder'] => {
    const animal = ladderSticker();
    if (!animal) return null;
    const prev = i.owned.get(animal.sticker.key);
    // Shiny is only rolled for an animal that is given.
    const shiny = (prev?.shiny ?? false) || (qualifying && rollShiny(i.rng));
    return {
      key: animal.sticker.key,
      multiple: animal.multiple,
      isNew: !prev,
      count: (prev?.count ?? 0) + 1,
      shiny,
      ...(animal.sets !== undefined ? { sets: animal.sets } : {}),
    };
  };
  // The old rule rolls the shiny before the drop, as it always did.
  let ladder: AwardResult['ladder'] = oneSticker ? null : pickLadder();

  const earned: Bonus[] = [];
  const milestone = i.statsAfter.workouts > i.statsBefore.workouts ? milestoneCount(i.statsAfter.workouts, set2) : null;
  if (milestone !== null) {
    const key = milestoneSticker(milestone, set2);
    earned.push({ kind: 'milestone', key: key && !ownedKeys.has(key) ? key : null, value: milestone });
  }
  if (set2) {
    for (const h of seasonalEarned(i.log, timeZone, i.seasonsEarned ?? [])) earned.push({ kind: 'seasonal', key: h.key, value: h.year });
    for (const key of prStickersCrossed(i.statsBefore.prCount, i.statsAfter.prCount, ownedKeys)) earned.push({ kind: 'pr', key, value: null });
  }
  if (newStickers) {
    for (const s of newLegends(i.statsAfter, i.legendStats ?? NO_LEGEND_STATS, ownedKeys, i.log)) {
      earned.push({ kind: 'legend', key: s.key, value: null });
    }
  }
  if (set2) {
    for (const key of firstsEarned(i.log, { coachLogged: i.coachLogged === true, timeZone }, ownedKeys)) {
      earned.push({ kind: 'first', key, value: null });
    }
  }
  // A landmark is earned when the streak moves up a week, not by a second workout in the same week.
  const landmarks = i.statsAfter.streak > i.statsBefore.streak ? journeyStep(i.statsAfter.streak, set2).reached : [];
  for (const key of landmarks) earned.push({ kind: 'landmark', key, value: null });
  for (const s of newRareFinds(i.statsBefore, i.statsAfter, ownedKeys)) earned.push({ kind: 'rare', key: s.key, value: null });

  const pick = pickBonus({
    earned,
    // While the new stickers are off, a waiting Legend is neither given nor dropped: it waits until they are on.
    // Likewise a waiting set-2 bonus while set 2 is off.
    queue: (i.bonusQueue ?? []).filter((q) => (newStickers || q.kind !== 'legend') && (set2 || !isSet2Bonus(q))),
    logId: i.log.id,
    finishedAt: i.log.finishedAt ?? '',
    owned: ownedKeys,
  });
  let give = pick.give;
  // A waiting milestone whose sticker the client got meanwhile is just the celebration.
  if (give?.kind === 'milestone' && give.key !== null && ownedKeys.has(give.key)) give = { ...give, key: null };
  if (!give && qualifying) {
    const drop = rollDrop(i.rng, ownedKeys, oneSticker ? DROP_CHANCE : DROP_CHANCE_BEFORE_ONE_STICKER);
    if (drop) give = { kind: 'drop', key: drop, value: null };
  }
  if (oneSticker) {
    // A re-award follows what was stored (apply_award keeps the stored bonus); a first award, what it gives now.
    const bonusSticker = i.stored ? awardBonusStickers(i.stored).length > 0 : isSticker(give);
    if (!bonusSticker) ladder = pickLadder();
  }
  const special = give && give.key !== null && SPECIAL_KINDS.has(give.kind) ? give.key : null;
  const keyOf = (kind: Bonus['kind']) => (give?.kind === kind && give.key !== null ? [give.key] : []);

  const prs = detectPrs(i.log, i.prHistory, i.firstLogOfExercise);
  const roundedKg = Math.round(volumeKg * 1000) / 1000;
  if (oneSticker && i.stored) {
    // A re-award of a rule workout: its bonus stays the one stored (apply_award keeps it too) and the queue is untouched.
    const { drop, rare, landmarks, legends, milestone, specials, seasonYear } = i.stored;
    return {
      award: {
        ladder,
        drop,
        rare,
        landmarks,
        ...(legends ? { legends } : {}),
        milestone,
        prs,
        volumeKg: roundedKg,
        oneSticker: true,
        ...(specials ? { specials } : {}),
        ...(seasonYear !== undefined ? { seasonYear } : {}),
      },
      fromQueue: null,
      enqueue: [],
      discard: [],
    };
  }
  return {
    award: {
      ladder,
      drop: keyOf('drop')[0] ?? null,
      rare: keyOf('rare'),
      landmarks: keyOf('landmark'),
      ...(give?.kind === 'legend' ? { legends: keyOf('legend') } : {}),
      milestone: give?.kind === 'milestone' ? give.value : null,
      prs,
      volumeKg: roundedKg,
      ...(oneSticker ? { oneSticker: true } : {}),
      ...(special ? { specials: [special] } : {}),
      ...(special && give?.kind === 'seasonal' && give.value !== null ? { seasonYear: give.value } : {}),
    },
    fromQueue: pick.fromQueue,
    enqueue: pick.enqueue,
    discard: pick.discard,
  };
}

/** The award alone (planAward without the queue changes). */
export function computeAward(i: AwardInput): AwardResult {
  return planAward(i).award;
}

export type RevealCard = {
  /** 'special': a sticker set 2 bonus sticker (a milestone's, a PR count's, a first, a seasonal one). */
  type: 'ladder' | 'legend' | 'special' | 'drop' | 'rare' | 'landmark' | 'milestone';
  key?: string;
  value?: number;
};

/** The reveal cards in the order they are shown: ladder, Legend, set-2 special, drop, rare finds, landmarks, milestone. */
export function revealCards(r: AwardResult): RevealCard[] {
  const cards: RevealCard[] = [];
  if (r.ladder) cards.push({ type: 'ladder', key: r.ladder.key, value: r.ladder.multiple });
  for (const key of r.legends ?? []) cards.push({ type: 'legend', key });
  for (const key of r.specials ?? []) cards.push({ type: 'special', key });
  if (r.drop) cards.push({ type: 'drop', key: r.drop });
  for (const key of r.rare) cards.push({ type: 'rare', key });
  for (const key of r.landmarks) cards.push({ type: 'landmark', key });
  if (r.milestone !== null) cards.push({ type: 'milestone', value: r.milestone });
  return cards;
}
