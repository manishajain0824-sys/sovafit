// What the sticker reveal shows, and the queue of reveals that could not be shown yet. Pure (no network, no
// React), so it is unit tested. The server call lives in awards.ts.
//
// Rules for the cards come from @caltracker/shared (pickLadderAnimal, revealCards, STICKERS); this file only turns
// them into the words and the order on screen.
import {
  STICKERS,
  completedSetCount,
  formatLogVolume,
  multipleText,
  instantMs,
  ladderHistoryBefore,
  logVolumeKg,
  pickLadderAnimal,
  pickLightAnimal,
  revealCards,
  type AwardResult,
  type LadderAward,
  type LadderPick,
  type Units,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import type { KeyValueStorage } from './log-store';
import { workoutStickerCard, type CardContext, type StickerCardData } from './sticker-card-logic';

export const NEW_PILL = 'NEW for your zoo book';
/** The gold pill on a Legend's reveal card (approved mockup, 2026-11-24). */
export const LEGEND_PILL = 'NEW LEGEND';
/** A reveal nobody could collect for this long is dropped (the log never uploaded, or the server never answered). */
export const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type RevealCardView = {
  /** Stable per card, so a card remounts (and its pop plays) when it changes. */
  id: string;
  /** 'special': a sticker set 2 milestone, personal-best, first or seasonal sticker. */
  type: 'ladder' | 'legend' | 'special' | 'drop' | 'rare' | 'landmark' | 'milestone';
  /** Sticker art key; null for a milestone, which shows its number instead. */
  stickerKey: string | null;
  /** Small line above the sticker: "You lifted 3,240 lb" on the ladder card, "Surprise!" for a late one. */
  lead: string;
  headline: string;
  pill: string | null;
  fact: string | null;
  shiny: boolean;
  /** The sticker card the reveal shows (and saves); null for a card with no sticker. */
  card: StickerCardData | null;
};

const byKey = new Map(STICKERS.map((s) => [s.key, s]));
const nameOf = (key: string) => byKey.get(key)?.name ?? key;
const factOf = (key: string) => byKey.get(key)?.fact ?? null;

/**
 * "1.5 Giraffes", "Almost 10 Bulls": the reveal's headline, by the card's never-round-up rule (shared card-wording),
 * from the workout's weight over the animal's, or the award's own multiple when the weight isn't known.
 */
function multipleHeadline(volumeKg: number, multiple: number, key: string): string {
  const weight = byKey.get(key)?.weightKg;
  const ratio = volumeKg > 0 && weight ? volumeKg / weight : multiple;
  return multipleText(ratio, nameOf(key));
}

function ladderView(
  volumeKg: number,
  units: Units,
  ladder: { key: string; multiple: number; isNew: boolean; count: number; shiny: boolean; sets?: number },
  surprise: boolean,
  workoutName: string | null,
  set2 = false,
): RevealCardView {
  const name = nameOf(ladder.key);
  const card = workoutStickerCard(
    { type: 'ladder', key: ladder.key, isNew: ladder.isNew, count: ladder.count, shiny: ladder.shiny, sets: ladder.sets },
    { volumeKg, units, workoutName, set2, surprise },
  );
  const repeat = !ladder.isNew;
  // A light animal (sticker set 2) was earned by sets, not weight: "You did 12 sets", no multiple.
  if (byKey.get(ladder.key)?.tier === 'light') {
    const sets = ladder.sets ?? null;
    return {
      id: `ladder:${ladder.key}`,
      type: 'ladder',
      stickerKey: ladder.key,
      lead: surprise ? 'Surprise!' : sets ? `You did ${sets} ${sets === 1 ? 'set' : 'sets'}` : 'Every workout counts',
      headline: ladder.shiny ? `✦ Shiny ${name.toLowerCase()}!` : repeat ? `Another ${name.toLowerCase()}! ×${ladder.count}` : `${name}!`,
      pill: ladder.isNew ? NEW_PILL : null,
      fact: factOf(ladder.key),
      shiny: ladder.shiny,
      card,
    };
  }
  const headline = ladder.shiny
    ? `✦ Shiny ${name.toLowerCase()}!`
    : repeat
      ? `Another ${name.toLowerCase()}! ×${ladder.count}`
      : `${multipleHeadline(volumeKg, ladder.multiple, ladder.key)}!`;
  return {
    id: `ladder:${ladder.key}`,
    type: 'ladder',
    stickerKey: ladder.key,
    lead: surprise ? 'Surprise!' : `You lifted ${formatLogVolume(volumeKg, units).replace(/ lifted$/, '')}`,
    headline,
    pill: ladder.isNew ? NEW_PILL : null,
    fact: factOf(ladder.key),
    shiny: ladder.shiny,
    card,
  };
}

/**
 * The animal this phone expects the server to pick for the log: the same shared rule, seeded by the same log id,
 * with the client's ladder awards of the logs finished before it (ladderAwards: the server's, plus the phone's own
 * previews it has not awarded yet).
 */
export function previewLadder(
  log: WorkoutLogDoc,
  ladderAwards: readonly LadderAward[],
  withDinos = false,
  /** Sticker set 2 is granted: under the lightest animal, a light animal by completed sets (the shared rule). */
  withLight = false,
): LadderPick | null {
  const history = log.finishedAt
    ? ladderHistoryBefore(ladderAwards, { id: log.id, finishedAt: log.finishedAt })
    : ladderAwards.map((a) => a.key);
  const animal = pickLadderAnimal(logVolumeKg(log), history, log.id, null, withDinos);
  if (animal || !withLight) return animal;
  const light = pickLightAnimal(completedSetCount(log), history, log.id);
  return light ? { sticker: light, multiple: 1 } : null;
}

/**
 * The cards to show, in order. Once the server's award is there it decides: its animal (or none: a bonus sticker
 * took its place under the one-sticker rule, or the workout was too light), then its drop, rare finds, landmarks and
 * Legends. While the server is still being asked (`asking`) there is no card: under one sticker per workout a
 * landmark, drop or other bonus can take the animal's place, so a preview animal shown then could vanish and never
 * be given (owner, 2026-12-02: a bison flashed before Petra). Only when the wait is over with no answer (no signal)
 * does the ladder card come from this phone's own log, without a pill (only the server knows whether it is new).
 * A log with no weighted sets has no ladder card. `withDinos`: the server grants dinosaurs now (useNewStickers).
 */
export function buildRevealCards(
  log: WorkoutLogDoc,
  award: AwardResult | null,
  units: Units,
  ladderAwards: readonly LadderAward[],
  withDinos = false,
  set2 = false,
  asking = false,
): RevealCardView[] {
  if (!award && asking) return [];
  const volumeKg = logVolumeKg(log);
  const cards: RevealCardView[] = [];

  const local = previewLadder(log, ladderAwards, withDinos, set2);
  // Once the award is there, its animal (or its lack of one) wins over the preview.
  const ladder = award
    ? award.ladder
    : local
      ? { key: local.sticker.key, multiple: local.multiple, isNew: false, count: 0, shiny: false, sets: completedSetCount(log) }
      : null;
  if (ladder) {
    const view = ladderView(volumeKg, units, ladder, false, log.name, set2);
    // Before the server answers nothing is known about "new" or "×N": a plain "1.4 Giraffes!", no pill.
    if (!award?.ladder) {
      const name = nameOf(ladder.key);
      view.headline = byKey.get(ladder.key)?.tier === 'light' ? `${name}!` : `${multipleHeadline(volumeKg, ladder.multiple, ladder.key)}!`;
    }
    cards.push(view);
  }
  if (award) cards.push(...extraCards(award, false, { volumeKg, units, workoutName: log.name, set2 }));
  return cards;
}

/**
 * The award call for the reveal, never rejecting: any failure (the queue's storage, a bug) is "no answer", so the
 * reveal stops waiting and falls back to the phone's own animal instead of staying on "Checking for surprises…".
 */
export function awardOrNull(call: () => Promise<AwardResult | null>): Promise<AwardResult | null> {
  try {
    return call().catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

/** "Workout #10": the milestone this workout reached, for its summary (once, never a later surprise); null if none. */
export function milestoneLine(award: Pick<AwardResult, 'milestone'> | null): string | null {
  return award?.milestone ? `Workout #${award.milestone}` : null;
}

/** Every card after the ladder one. `surprise` titles them "Surprise!" (collected on a later app open). */
function extraCards(award: AwardResult, surprise: boolean, ctx: CardContext): RevealCardView[] {
  const out: RevealCardView[] = [];
  for (const c of revealCards(award)) {
    if (c.type === 'ladder') continue;
    // A milestone ("Workout #1") shows once, on the workout's summary: never as a reveal card or a late surprise.
    if (c.type === 'milestone') continue;
    const key = c.key ?? '';
    const def = byKey.get(key);
    const legend = c.type === 'legend';
    const special = c.type === 'special';
    out.push({
      id: `${c.type}:${key}`,
      type: c.type,
      stickerKey: key,
      lead: surprise
        ? 'Surprise!'
        : special
          ? specialLead(def?.kind)
          : legend
          ? 'A Legend appears!'
          : c.type === 'drop'
            ? 'A surprise visitor!'
            : c.type === 'rare'
              ? 'Rare find!'
              : 'Landmark reached!',
      headline: `${nameOf(key)}!`,
      pill: legend || (special && def?.gold) ? LEGEND_PILL : c.type === 'landmark' ? null : NEW_PILL,
      fact: factOf(key),
      shiny: false,
      card: workoutStickerCard({ type: c.type, key }, { ...ctx, surprise }),
    });
  }
  return out;
}

/** The small line above a set-2 special sticker on its reveal card. */
function specialLead(kind: string | undefined): string {
  switch (kind) {
    case 'milestone':
      return 'Milestone!';
    case 'pr':
      return 'Personal best!';
    case 'seasonal':
      return 'Seasonal sticker!';
    default:
      return 'A first!';
  }
}

/**
 * The cards for an award collected later ("Surprise!"): the ladder animal was already shown when the workout
 * finished, so it comes back only if it turned out shiny.
 */
export function surpriseCards(award: AwardResult, units: Units, volumeKg: number, workoutName: string | null = null): RevealCardView[] {
  const cards: RevealCardView[] = [];
  if (award.ladder?.shiny) cards.push(ladderView(volumeKg, units, award.ladder, true, workoutName));
  cards.push(...extraCards(award, true, { volumeKg, units, workoutName }));
  return cards;
}

// ---- the ladder history ---------------------------------------------------------------------------------
// The preview needs the animals the client was awarded before, like the server. The phone keeps the server's list
// (refreshed whenever there is signal) and its own previews of workouts the server hasn't awarded yet, so two
// workouts in a row with no signal still preview what the server will pick.

/** `server`: the client's ladder awards with this coach, as last read. `local`: this phone's unconfirmed previews. */
export type LadderCache = { server: LadderAward[]; local: LadderAward[] };

export const emptyLadderCache: LadderCache = { server: [], local: [] };

export const ladderCacheKey = (userId: string, workspaceId: string) => `caltracker.ladderAwards.${userId}.${workspaceId}`;

function isLadderAward(v: unknown): v is LadderAward {
  if (typeof v !== 'object' || v === null) return false;
  const a = v as Record<string, unknown>;
  return typeof a.logId === 'string' && typeof a.finishedAt === 'string' && typeof a.key === 'string';
}

/** The saved history, or an empty one when there is none or it is unreadable. */
export function parseLadderCache(raw: string | null): LadderCache {
  if (!raw) return emptyLadderCache;
  try {
    const v = JSON.parse(raw) as { server?: unknown; local?: unknown };
    if (!Array.isArray(v.server) || !Array.isArray(v.local)) return emptyLadderCache;
    if (!v.server.every(isLadderAward) || !v.local.every(isLadderAward)) return emptyLadderCache;
    return { server: v.server, local: v.local };
  } catch {
    return emptyLadderCache;
  }
}

/**
 * The server's list replaces the old one; previews of logs it now has an award for are dropped. `awardedLogIds`: every
 * log the server has an award for, with or without an animal (a workout whose bonus sticker took the place of its
 * animal is not in the ladder list, and its preview must not count). Missing: the ladder list's logs only.
 */
export function withServerAwards(
  cache: LadderCache,
  server: LadderAward[],
  awardedLogIds: readonly string[] = server.map((a) => a.logId),
): LadderCache {
  const known = new Set([...server.map((a) => a.logId), ...awardedLogIds]);
  return { server, local: cache.local.filter((a) => !known.has(a.logId)) };
}

/** Forgets the phone's preview for a log (its award came with no animal). */
export function withoutLocalPick(cache: LadderCache, logId: string): LadderCache {
  return cache.local.some((a) => a.logId === logId) ? { ...cache, local: cache.local.filter((a) => a.logId !== logId) } : cache;
}

/** Remembers the phone's preview for a log (replacing an earlier one for the same log). */
export function withLocalPick(cache: LadderCache, pick: LadderAward): LadderCache {
  return { ...cache, local: [...cache.local.filter((a) => a.logId !== pick.logId), pick] };
}

/** Every ladder award to count: the server's, then previews it doesn't have yet that are under a week old. */
export function ladderAwardsFrom(cache: LadderCache, nowMs: number): LadderAward[] {
  const known = new Set(cache.server.map((a) => a.logId));
  const fresh = cache.local.filter((a) => !known.has(a.logId) && nowMs - instantMs(a.finishedAt) <= PENDING_MAX_AGE_MS);
  return [...cache.server, ...fresh];
}

// ---- the pending queue ----------------------------------------------------------------------------------

/** A finished workout whose award the phone hasn't shown yet. `result` is null until the server has answered. */
export type PendingReveal = { logId: string; at: string; volumeKg: number; result: AwardResult | null };

export const pendingKey = (userId: string) => `caltracker.pendingReveals.${userId}`;

export type RevealQueue = {
  list(): Promise<PendingReveal[]>;
  /** Adds the entry, or merges into the one with the same logId: a known result is never replaced by null. */
  add(entry: PendingReveal): Promise<void>;
  remove(logId: string): Promise<void>;
  /**
   * Fills in the server's answer for an entry that is still waiting for one. False, and nothing is written, when the
   * entry is gone (shown and removed meanwhile) or already has an answer: an answer never puts an entry back.
   */
  answer(logId: string, result: AwardResult): Promise<boolean>;
};

function isPending(v: unknown): v is PendingReveal {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return typeof e.logId === 'string' && typeof e.at === 'string' && typeof e.volumeKg === 'number';
}

export function createRevealQueue(storage: KeyValueStorage, userId: string): RevealQueue {
  const key = pendingKey(userId);
  const read = async (): Promise<PendingReveal[]> => {
    try {
      const raw = await storage.getItem(key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isPending) : [];
    } catch {
      return [];
    }
  };
  // One write at a time, so two adds can't overwrite each other.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };
  return {
    list: () => serial(read),
    add: (entry) =>
      serial(async () => {
        const all = await read();
        const at = all.findIndex((e) => e.logId === entry.logId);
        if (at === -1) all.push(entry);
        else all[at] = { ...all[at], ...entry, result: entry.result ?? all[at].result };
        await storage.setItem(key, JSON.stringify(all));
      }),
    remove: (logId) =>
      serial(async () => {
        const all = await read();
        const left = all.filter((e) => e.logId !== logId);
        if (left.length === all.length) return;
        if (left.length === 0) await storage.removeItem(key);
        else await storage.setItem(key, JSON.stringify(left));
      }),
    answer: (logId, result) =>
      serial(async () => {
        const all = await read();
        const at = all.findIndex((e) => e.logId === logId);
        if (at === -1 || all[at].result) return false;
        all[at] = { ...all[at], result };
        await storage.setItem(key, JSON.stringify(all));
        return true;
      }),
  };
}

// ---- classifying the award call ---------------------------------------------------------------------------

/**
 * What to do with a failed award call. 'none': nothing to show and nothing to queue (the coach removed this
 * client). 'retry': the server doesn't have the finished log yet (still uploading), so ask again shortly.
 * 'later': queue it for the next app open.
 */
export function classifyAwardFailure(status: number | null, hint: string | null): 'none' | 'retry' | 'later' {
  if (status === 403 && hint === 'not_a_client') return 'none';
  if (status === 404 || status === 409) return 'retry';
  return 'later';
}

/** One answer from award-workout, as the phone reads it (see classifyAwardFailure). */
export type AwardCall = { kind: 'ok'; result: AwardResult } | { kind: 'none' } | { kind: 'retry' } | { kind: 'later' };

/**
 * Asks made at the same moment under one key share one request: the reveal, the summary, Today and the ask after an
 * upload never have two calls to award-workout on their way for the same workout. An ask made after the request has
 * ended is a new request. `going(key)`: a request under this key is on its way right now.
 */
export type SharedCalls<T> = ((key: string, start: () => Promise<T>) => Promise<T>) & { going: (key: string) => boolean };
export function createSharedCalls<T>(): SharedCalls<T> {
  const going = new Map<string, Promise<T>>();
  const call = (key: string, start: () => Promise<T>): Promise<T> => {
    const running = going.get(key);
    if (running) return running;
    const mine = start().finally(() => {
      if (going.get(key) === mine) going.delete(key);
    });
    going.set(key, mine);
    return mine;
  };
  return Object.assign(call, { going: (key: string) => going.has(key) });
}

/**
 * Awards waiting to be shown (Today's "Surprise!" check): asks the server for the ones it hasn't answered yet and
 * returns those it has. Entries that are too old are dropped; an entry whose log still hasn't reached the server
 * stays queued.
 */
export async function collectQueued(deps: { queue: RevealQueue; ask: (logId: string) => Promise<AwardCall>; now: () => number }): Promise<PendingReveal[]> {
  const ready: PendingReveal[] = [];
  for (const e of await deps.queue.list()) {
    if (e.result) {
      ready.push(e);
      continue;
    }
    const r = await deps.ask(e.logId);
    if (r.kind === 'ok') {
      // answer, not add: the ask can take seconds, and an entry removed meanwhile (shown and put away through another
      // look, or the client was removed) must not come back. What is stored now is what shows.
      await deps.queue.answer(e.logId, r.result);
      const stored = (await deps.queue.list()).find((x) => x.logId === e.logId);
      if (stored?.result) ready.push(stored);
    } else if (r.kind === 'none' || expired(e, deps.now())) {
      await deps.queue.remove(e.logId);
    }
  }
  return ready;
}

/** True for a save the server applied and now holds as a finished workout of the client's own (not one the coach logs). */
export function finishedLogSaved(result: { applied: boolean; status: string; loggedByOther?: boolean }): boolean {
  return result.applied && result.status === 'completed' && result.loggedByOther !== true;
}

/**
 * A finished workout has just reached the server (finishedLogSaved): if its award is still waiting in the queue
 * without an answer (finished with no signal, or the server was slow), ask for it now, once, and keep the answer in
 * the queue. Before (owner, 27 Dec 2026) the queued ask went out again only when Today came back into view or the app
 * returned to the front, so a client who stayed on Today saw "Updating…" on the Streak and sticker tiles until the
 * server's own job ran, up to 15 minutes later.
 *
 * Nothing is shown from here: the answer waits in the queue and "Surprise!" opens when Today next looks, as before.
 * `signedIn`: still the account the queue belongs to, checked before the ask and again before the answer is used. A
 * failed ask leaves the entry as it was, for Today's next look. Never throws.
 *
 * `joins`: a request for this workout is already on its way (asks share one request, createSharedCalls). Such a
 * request may have left before the workout was on the server, so its "not yet" (retry / later) says nothing about
 * now: this asks once more after it, never a third time. Its own request that ends in "not yet" is not asked again.
 */
export async function askQueuedAward(deps: {
  logId: string;
  queue: RevealQueue;
  ask: (logId: string) => Promise<AwardCall>;
  signedIn: () => boolean;
  joins?: (logId: string) => boolean;
}): Promise<'answered' | 'removed' | 'kept' | 'nothing-queued' | 'signed-out'> {
  try {
    if (!deps.signedIn()) return 'signed-out';
    const waiting = (await deps.queue.list()).find((e) => e.logId === deps.logId);
    if (!waiting || waiting.result) return 'nothing-queued';
    // Read in the same step as the ask (nothing awaited between), so it is true exactly when this ask joins.
    const joined = deps.joins?.(deps.logId) ?? false;
    let r = await deps.ask(deps.logId);
    // Someone else (or nobody) is signed in now: the answer may be theirs to a question that was not.
    if (!deps.signedIn()) return 'signed-out';
    if (joined && (r.kind === 'retry' || r.kind === 'later')) {
      r = await deps.ask(deps.logId);
      if (!deps.signedIn()) return 'signed-out';
    }
    if (r.kind === 'ok') return (await deps.queue.answer(deps.logId, r.result)) ? 'answered' : 'nothing-queued';
    if (r.kind === 'none') {
      await deps.queue.remove(deps.logId);
      return 'removed';
    }
    return 'kept';
  } catch {
    return 'kept';
  }
}

/**
 * The summary's award for a workout finished on this phone: the stored one, or, when the server has none yet, one
 * ask to award-workout (it stores and returns the award once the finished log has uploaded). Before (owner, 26 Dec
 * 2026) the summary only read the stored award: when the reveal's own ask had failed or given up (no signal, an
 * upload slower than its wait), nothing asked again until the next visit to Today, so Share stayed "not ready" for
 * as long as the summary was open. `gone`: the client was removed, there never will be an award, stop asking.
 * Never throws (both reads answer null or a kind).
 */
export async function storedOrAskedAward(
  read: () => Promise<AwardResult | null>,
  ask: () => Promise<AwardCall>,
): Promise<{ award: AwardResult | null; gone: boolean }> {
  const stored = await read();
  if (stored) return { award: stored, gone: false };
  const asked = await ask();
  if (asked.kind === 'ok') return { award: asked.result, gone: false };
  return { award: null, gone: asked.kind === 'none' };
}

/** True when a pending entry is too old to keep trying. */
export const expired = (e: PendingReveal, nowMs: number) => nowMs - Date.parse(e.at) > PENDING_MAX_AGE_MS;

// ---- the summary's sticker row and PR pills ----------------------------------------------------------------

export type SummarySticker = { key: string; label: string; shiny: boolean };

/** The stickers this workout earned, for the summary's row: the ladder animal with its count, then the rest. */
export function summaryStickers(award: AwardResult): SummarySticker[] {
  const out: SummarySticker[] = [];
  if (award.ladder) {
    out.push({
      key: award.ladder.key,
      label: `${nameOf(award.ladder.key)} ×${award.ladder.count}`,
      shiny: award.ladder.shiny,
    });
  }
  for (const key of [award.legends ?? [], award.specials ?? [], award.drop ?? [], award.rare, award.landmarks].flat()) {
    out.push({ key, label: nameOf(key), shiny: false });
  }
  return out;
}

export type SummaryHero = {
  key: string;
  shiny: boolean;
  /** "New sticker: Giraffe": read first by VoiceOver, before the card. */
  heading: string;
  /** The sticker card shown on the summary and saved by "Save image". */
  card: StickerCardData;
};

const BONUS_KIND = ['legend', 'special', 'drop', 'rare', 'landmark'] as const;

/**
 * The big sticker card on the summary, with "Save image": the workout's animal, or, when a bonus sticker took its
 * place (one sticker per workout), that bonus sticker. Null when the workout gave no sticker.
 */
export function summaryHero(
  award: AwardResult,
  volumeKg: number,
  units: Units,
  workoutName: string | null = null,
  set2 = false,
): SummaryHero | null {
  const ctx: CardContext = { volumeKg, units, workoutName, set2 };
  if (award.ladder) {
    const l = award.ladder;
    const name = nameOf(l.key);
    return {
      key: l.key,
      shiny: l.shiny,
      heading: l.isNew ? `New sticker: ${name}` : `Sticker: ${name}`,
      card: workoutStickerCard({ type: 'ladder', key: l.key, isNew: l.isNew, count: l.count, shiny: l.shiny, sets: l.sets }, ctx),
    };
  }
  const keys: Record<(typeof BONUS_KIND)[number], string | undefined> = {
    legend: award.legends?.[0],
    special: award.specials?.[0],
    drop: award.drop ?? undefined,
    rare: award.rare[0],
    landmark: award.landmarks[0],
  };
  const kind = BONUS_KIND.find((k) => keys[k]);
  if (!kind) return null;
  const key = keys[kind]!;
  const name = nameOf(key);
  return {
    key,
    shiny: false,
    heading: kind === 'legend' ? `New Legend: ${name}` : kind === 'landmark' ? `Sticker: ${name}` : `New sticker: ${name}`,
    card: workoutStickerCard({ type: kind, key }, ctx),
  };
}

const PR_KIND: Record<string, string> = { heaviest: 'heaviest', reps_at_weight: 'most reps', e1rm: 'best estimated max' };

/** "Bench press: heaviest" for each personal best this workout set. */
/** How many exercises set a personal best in this workout (Today's "2 new bests"). */
export function newBestCount(award: Pick<AwardResult, 'prs'>): number {
  return new Set(award.prs.map((p) => p.exerciseId)).size;
}

export function prPills(award: AwardResult, log: WorkoutLogDoc): string[] {
  const names = new Map<string, string>();
  for (const b of log.blocks) for (const ex of b.exercises) names.set(ex.exerciseId, ex.exerciseName);
  return award.prs.map((p) => `${names.get(p.exerciseId) ?? 'Exercise'}: ${PR_KIND[p.kind] ?? p.kind}`);
}
