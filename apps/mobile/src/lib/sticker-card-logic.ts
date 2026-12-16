// What the sticker card says (approved mockup, 2026-12-03: sovafit-ops/mockups/sticker-card): its badge, top line,
// pill, workout name, title and info row, for every sticker type. Pure, so it is unit tested. The weight wording
// (never round up) is @caltracker/shared's card-wording; this file only picks the words per sticker type.
import {
  LANDMARK_JOURNEY,
  STICKERS,
  SEASON_NAMES,
  cardReferenceKg,
  earnedParts,
  equivalenceParts,
  KG_PER_LB,
  formatTotalWeight,
  groupThousands,
  landmarkJourney,
  posterFirstName,
  type CardTextPart,
  type CommunityCard,
  type LegendRequirement,
  type StickerDef,
  type Units,
} from '@caltracker/shared';

export type StickerCardData = {
  stickerKey: string;
  /** "SHINY!" badge, gold stars beside the art and the foil over it. */
  shiny: boolean;
  /** Gold rim (Legends, and set 2's gold Simurgh and Golden mammoth). */
  gold: boolean;
  /** The speech bubble, one or two lines; null for none (the Zoo book, or before "new" is known). */
  badge: { lines: [string] | [string, string]; gold: boolean } | null;
  /** The line above the pill, drawn in capitals ("You have lifted"). */
  head: string;
  /** The one number (or word) that earned it. */
  pill: string;
  /** The workout's name, or "First earned …" in the Zoo book. */
  sub: string | null;
  title: string;
  info: CardTextPart[];
  /** Why it was awarded, as one sentence: the main text of the card's "i" (the fun fact only follows it). */
  reason: string;
  /** The whole card in one sentence, for VoiceOver. */
  label: string;
};

/** Where a card's sticker came from: the workout's animal, or one of the award's other stickers. */
export type CardSource =
  | { type: 'ladder'; key: string; isNew: boolean; count: number; shiny: boolean; sets?: number }
  | { type: 'legend' | 'special' | 'drop' | 'rare' | 'landmark'; key: string };

export type CardContext = {
  volumeKg: number;
  units: Units;
  workoutName: string | null;
  set2?: boolean;
  /** Collected on a later app open: the badge says SURPRISE! (a Legend keeps its gold LEGEND!). */
  surprise?: boolean;
  /**
   * Whose sticker, for other people reading it (a post in the Community feed): their first name ("Luis lifted",
   * "Parv’s first", "For finishing a first drop set"). Without it the card speaks to its owner ("You have lifted").
   */
  who?: string;
};

/** "Parv’s", "Luis’s". */
const possessive = (name: string) => `${name}’s`;

/** The card's words about its owner: "you" on their own phone, or their name for readers of a shared card. */
type Voice = {
  /** "You have done" / "Pat has done". */
  has: (verb: string) => string;
  /** "You completed" / "Pat completed". */
  did: (verb: string) => string;
  /** "You have lifted" / "Luis lifted": the pill's top line for a workout's total. */
  lifted: string;
  /** "Your first" / "Parv’s first". */
  their: (noun: string) => string;
  /** "your" / "a", inside a reason: "For finishing your first drop set" / "For finishing a first drop set". */
  your: string;
  /** For the equivalence's lead ("Luis lifted …"); undefined for "You". */
  who: string | undefined;
};

function voiceOf(who: string | undefined): Voice {
  if (!who) {
    return { has: (v) => `You have ${v}`, did: (v) => `You ${v}`, lifted: 'You have lifted', their: (n) => `Your ${n}`, your: 'your', who: undefined };
  }
  return { has: (v) => `${who} has ${v}`, did: (v) => `${who} ${v}`, lifted: `${who} lifted`, their: (n) => `${possessive(who)} ${n}`, your: 'a', who };
}

const voice = (ctx: Pick<CardContext, 'who'>) => voiceOf(ctx.who);

/** A weight in the reader's unit, rounded down (never up, even by a fraction of a pound): "2,204,622 lb". */
export function weightDown(kg: number, units: Units): string {
  const v = units === 'lb' ? kg / KG_PER_LB : kg;
  return `${groupThousands(String(Math.floor(v + 1e-9)))} ${units}`;
}

const byKey = new Map(STICKERS.map((s) => [s.key, s]));

const NEW_BADGE: StickerCardData['badge'] = { lines: ['NEW', 'STICKER!'], gold: false };

/** Names that read wrong after "The" (places, proper names). */
const NO_THE = new Set(['petra', 'big-ben', 'mount-fuji', 'mount-everest', 'machu-picchu', 'chichen-itza', 'christ-the-redeemer', 'old-faithful', 'pegasus', 'cerberus']);

function titleOf(key: string, def: StickerDef | undefined): string {
  if (key === 'sova') return 'Sova, the owl';
  const name = def?.name ?? key;
  return NO_THE.has(key) ? name : `The ${name}`;
}

/** The pill starts with a capital on the card ("By luck"); the spoken label keeps the sentence as it reads aloud. */
export const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const plain = (text: string): CardTextPart => ({ text });
const bold = (text: string): CardTextPart => ({ text, bold: true });
const count = (n: number, one: string, many: string) => `${groupThousands(String(n))} ${n === 1 ? one : many}`;

function ordinal(n: number): string {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

/** The next sticker of the same kind and requirement ("Next up: the Wolf at 20."), or null at the last one. */
function nextUp(def: StickerDef): string | null {
  const req = def.requirement;
  if (!req || !('value' in req)) return null;
  const next = STICKERS.filter((s) => s.kind === def.kind && s.requirement?.kind === req.kind && 'value' in s.requirement && s.requirement.value > req.value).sort(
    (a, b) => (a.requirement as { value: number }).value - (b.requirement as { value: number }).value,
  )[0];
  return next ? ` Next up: the ${next.name} at ${(next.requirement as { value: number }).value}.` : null;
}

/** The workout's total as the rest of the app shows it ("3,175 lb lifted" on the summary), so the two always match. */
const total = (ctx: CardContext) => formatTotalWeight(ctx.volumeKg, ctx.units);

/** The head and pill for a requirement (rare finds, Legends): what earned it, in words. */
function countLines(req: LegendRequirement, units: Units, v: Voice): { head: string; pill: string } | null {
  switch (req.kind) {
    case 'workouts':
      return { head: v.has('done'), pill: count(req.value, 'workout', 'workouts') };
    case 'streak':
      return { head: v.their('streak'), pill: count(req.value, 'week', 'weeks') };
    case 'prs':
      return { head: v.has('set'), pill: count(req.value, 'personal best', 'personal bests') };
    case 'volume': {
      const [n, unit] = weightDown(req.value, units).split(' ');
      return { head: v.has('lifted in total'), pill: `${n}+ ${unit}` };
    }
    default: {
      // Comeback, winter, early, late, 3 personal bests in one workout, luck: the card says what was done, not the weight
      // ("Luis set | 3 personal bests in one workout").
      const { verb, amount } = earnedParts(req, units);
      return { head: v.did(verb), pill: amount };
    }
  }
}

const clock = (hour: number) => (hour === 0 ? '12 am' : hour < 12 ? `${hour} am` : hour === 12 ? '12 pm' : `${hour - 12} pm`);

function legendReason(req: LegendRequirement, units: Units): CardTextPart[] {
  switch (req.kind) {
    case 'workouts':
      return [plain('A Legend, for '), bold(count(req.value, 'workout', 'workouts')), plain('.')];
    case 'streak':
      return [plain('A Legend, for training '), bold(`${count(req.value, 'week', 'weeks')} in a row`), plain('.')];
    case 'prs':
      return [plain('A Legend, for '), bold(count(req.value, 'personal best', 'personal bests')), plain('.')];
    case 'prsInOneWorkout':
      return [plain('A Legend, for '), bold(`personal bests on ${req.value} exercises`), plain(' in one workout.')];
    case 'volume':
      return [plain('A Legend, for passing '), bold(weightDown(req.value, units)), plain(' lifted with Sovafit.')];
    case 'comeback':
      return [plain('A Legend, for '), bold('coming back'), plain(` after ${req.days} or more days off.`)];
    case 'winter':
      return [plain('A Legend, for '), bold(`${req.value} workouts`), plain(' in one winter.')];
    case 'early':
      return [plain('A Legend, for '), bold(`${req.value} workouts before ${clock(req.hour)}`), plain('.')];
    case 'late':
      return [plain('A Legend, for '), bold(`${req.value} workouts from ${clock(req.hour)}`), plain('.')];
    case 'luck':
      return [plain('A Legend, found '), bold('by luck'), plain('.')];
  }
}

function rareReason(req: LegendRequirement, units: Units, v: Voice): CardTextPart[] {
  switch (req.kind) {
    case 'workouts':
      return [plain('For reaching '), bold(count(req.value, 'workout', 'workouts')), plain('.')];
    case 'streak':
      return [plain('For training '), bold(`${count(req.value, 'week', 'weeks')} in a row`), plain('.')];
    case 'prs':
      return [plain(`For ${v.your} `), bold(`${ordinal(req.value)} personal best`), plain('.')];
    case 'volume':
      return [plain('For passing '), bold(weightDown(req.value, units)), plain(' lifted with Sovafit.')];
    default:
      return legendReason(req, units);
  }
}

/** `your` is "your" on the owner's card, "a" for readers of a shared one. */
const FIRSTS: Record<string, { pill: string; info: (your: string) => CardTextPart[]; fact?: boolean }> = {
  waterfall: { pill: 'Drop set', info: (y) => [plain(`For finishing ${y} `), bold('first drop set'), plain('.')] },
  'otter-pair': { pill: 'Superset', info: (y) => [plain(`For finishing ${y} `), bold('first superset'), plain('.')] },
  'oxpecker-and-rhino': {
    pill: 'Coach-logged workout',
    info: (y) => [plain(`For ${y} first workout `), bold(`logged with ${y} coach`), plain('.')],
  },
  sova: { pill: 'Night session', info: (y) => [plain(`For ${y} first workout `), bold('started from 9 pm'), plain('.')], fact: true },
};

/** A card's title in sentence case after "The": "The Diwali diya", not "The Diwali Diya". */
function seasonalTitle(def: StickerDef): string {
  const season = SEASON_NAMES[def.key] ?? '';
  const rest = def.name.slice(season.length).toLowerCase();
  return `The ${season}${rest}`;
}

type Body = Pick<StickerCardData, 'head' | 'pill' | 'info'> & Partial<Pick<StickerCardData, 'title' | 'badge' | 'reason'>>;

/** The workout's total as the pill ("You have lifted 9,420 lb"), or "Workout done" for a bodyweight workout. */
function liftedBody(ctx: CardContext, info: CardTextPart[]): Body {
  const v = voice(ctx);
  return ctx.volumeKg > 0 ? { head: v.lifted, pill: total(ctx), info } : { head: v.did('did it'), pill: 'Workout done', info };
}

function weightBody(key: string, def: StickerDef | undefined, ctx: CardContext): Body {
  const ref = cardReferenceKg(key);
  const parts = ref ? equivalenceParts(ctx.volumeKg, ref, def?.name ?? key, ctx.units).parts : [];
  // The card's info line is the animal comparison; the "i" says why the sticker came.
  return { ...liftedBody(ctx, parts), reason: ctx.volumeKg > 0 ? `For lifting ${total(ctx)} in one workout.` : 'For finishing a workout.' };
}

function specialBody(def: StickerDef, ctx: CardContext): Body {
  const req = def.requirement;
  const v = voice(ctx);
  switch (def.kind) {
    case 'milestone': {
      const n = req && 'value' in req ? req.value : 0;
      return { head: v.has('done'), pill: count(n, 'workout', 'workouts'), info: [plain('For reaching '), bold(count(n, 'workout', 'workouts')), plain(`.${nextUp(def) ?? ''}`)] };
    }
    case 'pr': {
      const n = req && 'value' in req ? req.value : 0;
      if (n === 1) {
        const ref = cardReferenceKg(def.key);
        // Readers get a calmer "For a first personal best." (approved feed mock-up, 2026-12-04).
        const why = plain(v.who ? 'For a first personal best.' : 'For your first personal best!');
        const compare = ref ? equivalenceParts(ctx.volumeKg, ref, def.name, ctx.units, { lead: 'you', who: v.who }).parts : [];
        if (ctx.volumeKg > 0 && compare.length) {
          const [first, ...rest] = compare;
          return { head: v.lifted, pill: total(ctx), info: [plain(`${why.text} ${first.text}`), ...rest], reason: why.text };
        }
        return { head: v.their('first'), pill: 'Personal best', info: [why] };
      }
      return {
        head: v.has('set'),
        pill: count(n, 'personal best', 'personal bests'),
        info: [plain(`For ${v.your} `), bold(`${ordinal(n)} personal best`), plain(`.${nextUp(def) ?? ''}`)],
      };
    }
    case 'first': {
      const f = FIRSTS[def.key];
      if (!f) return { head: v.their('first'), pill: def.name, info: [plain(def.fact)] };
      const why = f.info(v.your);
      return { head: v.their('first'), pill: f.pill, info: f.fact ? [...why, plain(` ${def.fact}`)] : why, reason: cardInfoText({ info: why }) };
    }
    case 'seasonal': {
      const season = SEASON_NAMES[def.key] ?? def.name;
      return {
        head: v.did('trained for'),
        pill: season,
        title: seasonalTitle(def),
        info: [plain('A seasonal sticker: '), bold('once a year'), plain(`, for a workout around ${season}.`)],
      };
    }
    default:
      return weightBody(def.key, def, ctx);
  }
}

function landmarkBody(key: string, ctx: CardContext): Body {
  const journey = ctx.set2 ? landmarkJourney(true) : LANDMARK_JOURNEY;
  const i = journey.findIndex((s) => s.key === key);
  const stop = journey[i] ?? landmarkJourney(true).find((s) => s.key === key);
  if (!stop) return liftedBody(ctx, []);
  const next = i >= 0 ? journey[i + 1] : undefined;
  const nextName = next ? byKey.get(next.key)?.name : undefined;
  const v = voice(ctx);
  return {
    head: v.their('streak'),
    pill: count(stop.week, 'week', 'weeks'),
    info: [bold(`Week ${stop.week}`), plain(` of ${v.who ? possessive(v.who) : 'your'} journey.${next && nextName ? ` Next stop: the ${nextName} at week ${next.week}.` : ''}`)],
  };
}

function finish(key: string, def: StickerDef | undefined, body: Body, extra: Pick<StickerCardData, 'shiny' | 'gold' | 'badge' | 'sub'>): StickerCardData {
  const card: Omit<StickerCardData, 'label'> = {
    stickerKey: key,
    title: body.title ?? titleOf(key, def),
    head: body.head,
    pill: body.pill,
    info: body.info,
    reason: body.reason ?? cardInfoText(body),
    ...extra,
    badge: body.badge === undefined ? extra.badge : body.badge,
  };
  return { ...card, label: cardLabel(card) };
}

/** The card for a sticker a workout just earned (the reveal, the summary, and the saved image). */
export function workoutStickerCard(src: CardSource, ctx: CardContext): StickerCardData {
  const card = workoutStickerCardBody(src, ctx);
  const sub = withTotal(card, ctx);
  return sub === card.sub ? card : { ...card, sub, label: cardLabel({ ...card, sub }) };
}

/** The longest workout name said beside the total, so "· 18,860 lb lifted" always fits the card's two lines. */
const NAME_WITH_TOTAL_MAX = 40;

/**
 * The workout's total under its name ("Monday Upper · 18,860 lb lifted", head coach feedback 8 Dec), on the workout's
 * own card (the reveal, the summary and the saved picture). Left out when the pill already says the total, when
 * nothing weighted was lifted (a bodyweight workout), and on a card without the workout's name (the Community feed).
 */
function withTotal(card: StickerCardData, ctx: CardContext): string | null {
  const name = ctx.workoutName?.trim();
  if (!name || !(ctx.volumeKg > 0)) return card.sub;
  const lifted = total(ctx);
  if (card.pill === lifted) return card.sub;
  const short = name.length > NAME_WITH_TOTAL_MAX ? `${name.slice(0, NAME_WITH_TOTAL_MAX - 1).trimEnd()}…` : name;
  return `${short} · ${lifted} lifted`;
}

function workoutStickerCardBody(src: CardSource, ctx: CardContext): StickerCardData {
  const def = byKey.get(src.key);
  const sub = ctx.workoutName?.trim() || null;
  const gold = src.type === 'legend' || def?.gold === true;
  if (src.type === 'ladder') {
    const badge: StickerCardData['badge'] = ctx.surprise
      ? { lines: src.shiny ? ['SURPRISE!', 'SHINY!'] : ['SURPRISE!'], gold: false }
      : src.shiny
      ? { lines: ['SHINY!'], gold: false }
      : src.isNew
        ? NEW_BADGE
        : src.count > 0
          ? { lines: ['AGAIN!', `×${src.count}`], gold: false }
          : null;
    let body: Body;
    if (def?.tier === 'light') {
      const sets = src.sets ?? 0;
      const min = def.minSets ?? 1;
      body = {
        head: voice(ctx).did('completed'),
        pill: sets > 0 ? count(sets, 'set', 'sets') : 'A workout',
        info: [plain('For finishing '), bold(min > 1 ? `${min} or more sets` : '1 set'), plain(` in a workout. ${def.fact}`)],
        reason: `For finishing ${min > 1 ? `${min} or more sets` : '1 set'} in a workout.`,
      };
    } else body = weightBody(src.key, def, ctx);
    return finish(src.key, def, body, { shiny: src.shiny, gold, badge, sub });
  }
  const req = def?.requirement;
  let body: Body;
  let badge: StickerCardData['badge'] = NEW_BADGE;
  switch (src.type) {
    case 'legend': {
      badge = { lines: ['LEGEND!'], gold: true };
      const lines = req ? countLines(req, ctx.units, voice(ctx)) : null;
      const reason = req ? legendReason(req, ctx.units) : [];
      body = lines ? { ...lines, info: reason } : liftedBody(ctx, reason);
      break;
    }
    case 'rare': {
      badge = { lines: ['RARE', 'FIND!'], gold: false };
      const lines = req ? countLines(req, ctx.units, voice(ctx)) : null;
      const reason = req ? rareReason(req, ctx.units, voice(ctx)) : [];
      body = lines ? { ...lines, info: reason } : liftedBody(ctx, reason);
      break;
    }
    case 'drop':
      badge = { lines: ['SURPRISE!'], gold: false };
      body = {
        head: voice(ctx).did('found'),
        pill: 'a surprise visitor',
        info: [plain('A surprise visitor. It turns up '), bold('at random'), plain(' after a workout.')],
      };
      break;
    case 'landmark':
      badge = { lines: ['LANDMARK!'], gold: false };
      body = landmarkBody(src.key, ctx);
      break;
    case 'special':
      body = def ? specialBody(def, ctx) : liftedBody(ctx, []);
      break;
  }
  if (ctx.surprise && src.type !== 'legend') badge = { lines: ['SURPRISE!'], gold: false };
  return finish(src.key, def, body, { shiny: false, gold, badge, sub });
}

type StickerPost = Extract<CommunityCard, { kind: 'sticker' }>;

/** What a sticker's card needs from the workout that earned it: its total, its finished sets, or nothing. */
function feedNeeds(def: StickerDef): 'volume' | 'sets' | null {
  const req = def.requirement;
  switch (def.kind) {
    case 'ladder':
      return def.tier === 'light' ? 'sets' : 'volume';
    case 'legend':
    case 'rare':
      return req && countLines(req, 'kg', voiceOf(undefined)) ? null : 'volume';
    case 'drop':
    case 'milestone':
    case 'pr':
    case 'first':
    case 'seasonal':
    case 'landmark':
      return null;
    default:
      return 'volume';
  }
}

const sourceType = (def: StickerDef): Exclude<CardSource['type'], 'ladder'> =>
  def.kind === 'legend' || def.kind === 'rare' || def.kind === 'drop' || def.kind === 'landmark' ? def.kind : 'special';

/**
 * A sticker post, or a workout post that carries a sticker (shared from the reveal), as one sticker post. The workout
 * is the earning one, so its numbers are the card's own. A first earning says count 1 (NEW STICKER!); a card without
 * firstEarn (built before 20261205950000) or a repeat says 2, which gives no NEW bubble (SHINY! when shiny). Null for
 * any other card.
 */
export function asStickerPost(card: CommunityCard): StickerPost | null {
  if (card.kind === 'sticker') return card;
  if (card.kind !== 'workout' || !card.stickerKey) return null;
  return {
    kind: 'sticker',
    stickerKey: card.stickerKey,
    shiny: card.shiny,
    count: card.firstEarn === true ? 1 : 2,
    volumeKg: card.volumeKg ?? null,
    setCount: card.setCount,
    numbersFrom: 'latest',
  };
}

/**
 * A sticker post in the Community feed (approved mock-up, 2026-12-04: sovafit-ops/mockups/feed-sticker-card): the
 * sticker card as it was earned, worded for readers ("Parv’s first", "Luis lifted"), in the reader's units, without
 * the workout's name. The numbers are the earning workout's, which the database copied onto the post. "You" (the
 * composer's own preview) keeps the owner's words. Null when the card needs a number the post doesn't carry (posts
 * from before 2026-12-04, or a workout since deleted): those keep the older card.
 */
export function feedStickerCard(post: CommunityCard, units: Units, posterName: string): StickerCardData | null {
  const card = asStickerPost(post);
  if (!card) return null;
  const def = byKey.get(card.stickerKey);
  if (!def) return null;
  const volume = card.volumeKg ?? null;
  const sets = card.setCount ?? null;
  const needs = feedNeeds(def);
  if ((needs === 'volume' && volume === null) || (needs === 'sets' && sets === null)) return null;
  const first = posterFirstName(posterName);
  const ctx: CardContext = { volumeKg: volume ?? 0, units, workoutName: null, who: first === 'You' ? undefined : first };
  // The feed never shows a repeat count (owner, 2026-12-04): NEW STICKER! only the first time; a repeat gets SHINY!
  // when shiny, else no bubble (count 0 gives none).
  const src: CardSource =
    def.kind === 'ladder'
      ? { type: 'ladder', key: def.key, isNew: card.count === 1, count: 0, shiny: card.shiny, sets: sets ?? 0 }
      : { type: sourceType(def), key: def.key };
  const c = workoutStickerCard(src, ctx);
  // A repeat whose numbers are its first earning (no award names the sticker) says so, never implying the latest.
  if (needs === null || card.count <= 1 || card.numbersFrom !== 'first') return c;
  const body: Omit<StickerCardData, 'label'> = { ...c, head: `The first time, ${ctx.who ? c.head : c.head.replace(/^You have /, 'you ').replace(/^You /, 'you ')}` };
  return { ...body, label: cardLabel(body) };
}

/** The card for a sticker shared from the Zoo book (no workout): no badge, its count, first earned date and fact. */
export function zooStickerCard(
  item: { key: string; name: string; fact: string; count: number; shiny: boolean; firstEarnedAt: string | null },
  formatDate: (iso: string) => string,
): StickerCardData {
  const def = byKey.get(item.key);
  const date = item.firstEarnedAt ? formatDate(item.firstEarnedAt) : '';
  const title = def?.kind === 'seasonal' ? seasonalTitle(def) : titleOf(item.key, def);
  return finish(
    item.key,
    def,
    { head: 'From my Zoo book', pill: `${item.name} ×${item.count}`, info: [plain(item.fact)], reason: item.fact, title },
    { shiny: item.shiny, gold: def?.kind === 'legend' || def?.gold === true, badge: null, sub: date ? `First earned ${date}` : null },
  );
}

/** The info row as one string. */
export function cardInfoText(card: Pick<StickerCardData, 'info'>): string {
  return card.info.map((p) => p.text).join('');
}

/** The feed card's "i" is about 23 pt; this grows its tap area to at least 44 x 44. */
export const INFO_HIT = { top: 11, bottom: 11, left: 11, right: 11 };

/**
 * What the card's "i" explains: the card's title, why the sticker was awarded (its reason) and, when the catalogue has
 * one for the sticker, its fun fact (docs/design/animal-facts.md, kept in STICKERS). An unknown sticker keeps the info line alone.
 */
export function cardInfoSheet(card: Pick<StickerCardData, 'title' | 'info'> & { stickerKey?: string; reason?: string }): { title: string; body: string } {
  const fact = STICKERS.find((s) => s.key === card.stickerKey)?.fact;
  // Why it was awarded comes first; the animal's fun fact only after it, never instead. A card without a reason keeps its info line.
  const meaning = card.reason ?? cardInfoText(card);
  // A first with no special wording has the fact as its whole info line.
  return { title: card.title, body: fact && !meaning.includes(fact) ? `${meaning}\n\n${fact}` : meaning };
}

const spokenBadge = (card: Pick<StickerCardData, 'badge'>) => {
  const badge = card.badge ? card.badge.lines.join(' ') : null;
  return badge ? badge.charAt(0) + badge.slice(1).toLowerCase() : null;
};

/**
 * What VoiceOver reads for the card on the reveal, after the top line (its own text, read first): the headline, then
 * the card, without saying the top line again ("Surprise!" as both top line and badge).
 */
export function revealCardLabel(lead: string, headline: string, card: StickerCardData): string {
  const badge = spokenBadge(card);
  const body = badge && badge.toLowerCase() === lead.toLowerCase() ? card.label.slice(badge.length).trimStart() : card.label;
  return `${headline} ${body}`;
}

function cardLabel(card: Omit<StickerCardData, 'label'>): string {
  const spoken = spokenBadge(card);
  return [spoken, `${card.head} ${card.pill}.`, card.sub ? `${card.sub}.` : null, `${card.title}.`, cardInfoText(card)].filter(Boolean).join(' ');
}
