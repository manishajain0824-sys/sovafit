import type { WorkoutLogDoc } from '../logs/schema';
import { pickBonus } from './bonus';
import type { Bonus, QueuedBonus } from './bonus';
import { logVolumeKg } from '../logs/summary';
import { journeyStep } from './streak';
import { instantMs, isQualifying, pickLadderAnimal } from './ladder';
import { newLegends, NO_LEGEND_STATS } from './legends';
import type { LegendStats } from './legends';
import { detectPrs } from './prs';
import type { PersonalRecord } from './prs';
import { milestoneFor, newRareFinds } from './rare';
import type { ClientStats } from './rare';
import { DROP_CHANCE, DROP_CHANCE_BEFORE_ONE_STICKER, rollDrop, rollShiny } from './rolls';
import type { Rng } from './rolls';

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
};

export type AwardResult = {
  ladder: { key: string; multiple: number; isNew: boolean; count: number; shiny: boolean } | null;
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
   * True when the one-sticker rule applied at this workout's first award (2026-11-28): it gave its animal or one bonus
   * sticker, never both. A correction or re-finish follows this, never the cutoff as it is now, so moving or clearing
   * the cutoff can never add a skipped animal. Missing: the old rule.
   */
  oneSticker?: boolean;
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

/** The bonus stickers an award gives (a drop, a rare find, a landmark, a Legend): everything but the animal and milestone. */
export function awardBonusStickers(r: AwardResult): string[] {
  return [...(r.drop ? [r.drop] : []), ...r.rare, ...r.landmarks, ...(r.legends ?? [])];
}

/**
 * What a finished workout earns. At most one bonus is given (milestone, then Legend, then streak landmark, then rare find,
 * then random drop; a waiting one counts too, see pickBonus), and a drop is only rolled when there is nothing else to
 * give. A milestone is not a sticker.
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
  const pickLadder = (): AwardResult['ladder'] => {
    const animal = pickLadderAnimal(volumeKg, i.ladderHistory, i.log.id, i.keepLadder, newStickers);
    if (!animal) return null;
    const prev = i.owned.get(animal.sticker.key);
    // Shiny is only rolled for an animal that is given.
    const shiny = (prev?.shiny ?? false) || (qualifying && rollShiny(i.rng));
    return { key: animal.sticker.key, multiple: animal.multiple, isNew: !prev, count: (prev?.count ?? 0) + 1, shiny };
  };
  // The old rule rolls the shiny before the drop, as it always did.
  let ladder: AwardResult['ladder'] = oneSticker ? null : pickLadder();

  const earned: Bonus[] = [];
  const milestone = i.statsAfter.workouts > i.statsBefore.workouts ? milestoneFor(i.statsAfter.workouts) : null;
  if (milestone !== null) earned.push({ kind: 'milestone', key: null, value: milestone });
  if (newStickers) {
    for (const s of newLegends(i.statsAfter, i.legendStats ?? NO_LEGEND_STATS, ownedKeys, i.log)) {
      earned.push({ kind: 'legend', key: s.key, value: null });
    }
  }
  // A landmark is earned when the streak moves up a week, not by a second workout in the same week.
  const landmarks = i.statsAfter.streak > i.statsBefore.streak ? journeyStep(i.statsAfter.streak).reached : [];
  for (const key of landmarks) earned.push({ kind: 'landmark', key, value: null });
  for (const s of newRareFinds(i.statsBefore, i.statsAfter, ownedKeys)) earned.push({ kind: 'rare', key: s.key, value: null });

  const pick = pickBonus({
    earned,
    // While the new stickers are off, a waiting Legend is neither given nor dropped: it waits until they are on.
    queue: (i.bonusQueue ?? []).filter((q) => newStickers || q.kind !== 'legend'),
    logId: i.log.id,
    finishedAt: i.log.finishedAt ?? '',
    owned: ownedKeys,
  });
  let give = pick.give;
  if (!give && qualifying) {
    const drop = rollDrop(i.rng, ownedKeys, oneSticker ? DROP_CHANCE : DROP_CHANCE_BEFORE_ONE_STICKER);
    if (drop) give = { kind: 'drop', key: drop, value: null };
  }
  if (oneSticker) {
    // A re-award follows what was stored (apply_award keeps the stored bonus); a first award, what it gives now.
    const bonusSticker = i.stored ? awardBonusStickers(i.stored).length > 0 : give !== null && give.kind !== 'milestone';
    if (!bonusSticker) ladder = pickLadder();
  }
  const keyOf = (kind: Bonus['kind']) => (give?.kind === kind && give.key !== null ? [give.key] : []);

  const prs = detectPrs(i.log, i.prHistory, i.firstLogOfExercise);
  const roundedKg = Math.round(volumeKg * 1000) / 1000;
  if (oneSticker && i.stored) {
    // A re-award of a rule workout: its bonus stays the one stored (apply_award keeps it too) and the queue is untouched.
    const { drop, rare, landmarks, legends, milestone } = i.stored;
    return {
      award: { ladder, drop, rare, landmarks, ...(legends ? { legends } : {}), milestone, prs, volumeKg: roundedKg, oneSticker: true },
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
  type: 'ladder' | 'legend' | 'drop' | 'rare' | 'landmark' | 'milestone';
  key?: string;
  value?: number;
};

/** The reveal cards in the order they are shown: ladder, Legend, drop, rare finds, landmarks, milestone. */
export function revealCards(r: AwardResult): RevealCard[] {
  const cards: RevealCard[] = [];
  if (r.ladder) cards.push({ type: 'ladder', key: r.ladder.key, value: r.ladder.multiple });
  for (const key of r.legends ?? []) cards.push({ type: 'legend', key });
  if (r.drop) cards.push({ type: 'drop', key: r.drop });
  for (const key of r.rare) cards.push({ type: 'rare', key });
  for (const key of r.landmarks) cards.push({ type: 'landmark', key });
  if (r.milestone !== null) cards.push({ type: 'milestone', value: r.milestone });
  return cards;
}
