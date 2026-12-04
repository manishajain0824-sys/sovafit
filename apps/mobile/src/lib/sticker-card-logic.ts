// What the sticker card says (approved mockup, 2026-12-03: sovafit-ops/mockups/sticker-card): its badge, top line,
// pill, workout name, title and info row, for every sticker type. Pure, so it is unit tested. The weight wording
// (never round up) is @caltracker/shared's card-wording; this file only picks the words per sticker type.
import {
  LANDMARK_JOURNEY,
  STICKERS,
  cardReferenceKg,
  equivalenceParts,
  KG_PER_LB,
  formatTotalWeight,
  groupThousands,
  landmarkJourney,
  type CardTextPart,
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
};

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

/** The head and pill for a count requirement (rare finds, Legends); null for the others. */
function countLines(req: LegendRequirement, units: Units): { head: string; pill: string } | null {
  switch (req.kind) {
    case 'workouts':
      return { head: 'You have done', pill: count(req.value, 'workout', 'workouts') };
    case 'streak':
      return { head: 'Your streak', pill: count(req.value, 'week', 'weeks') };
    case 'prs':
    case 'prsInOneWorkout':
      return { head: 'You have set', pill: count(req.value, 'personal best', 'personal bests') };
    case 'volume': {
      const [n, unit] = weightDown(req.value, units).split(' ');
      return { head: 'You have lifted in total', pill: `${n}+ ${unit}` };
    }
    default:
      return null;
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

function rareReason(req: LegendRequirement, units: Units): CardTextPart[] {
  switch (req.kind) {
    case 'workouts':
      return [plain('For reaching '), bold(count(req.value, 'workout', 'workouts')), plain('.')];
    case 'streak':
      return [plain('For training '), bold(`${count(req.value, 'week', 'weeks')} in a row`), plain('.')];
    case 'prs':
      return [plain('For your '), bold(`${ordinal(req.value)} personal best`), plain('.')];
    case 'volume':
      return [plain('For passing '), bold(weightDown(req.value, units)), plain(' lifted with Sovafit.')];
    default:
      return legendReason(req, units);
  }
}

const FIRSTS: Record<string, { pill: string; info: CardTextPart[]; fact?: boolean }> = {
  waterfall: { pill: 'Drop set', info: [plain('For finishing your '), bold('first drop set'), plain('.')] },
  'otter-pair': { pill: 'Superset', info: [plain('For finishing your '), bold('first superset'), plain('.')] },
  'oxpecker-and-rhino': { pill: 'Coach-logged workout', info: [plain('For your first workout '), bold('logged with your coach'), plain('.')] },
  sova: { pill: 'Night session', info: [plain('For your first workout '), bold('started from 9 pm'), plain('.')], fact: true },
};

const SEASON_NAMES: Record<string, string> = {
  'new-year-fireworks': 'New Year',
  'lunar-new-year-lantern': 'Lunar New Year',
  'halloween-bat': 'Halloween',
  'diwali-diya': 'Diwali',
  'thanksgiving-turkey': 'Thanksgiving',
  'winter-solstice-snowman': 'Winter solstice',
};

/** A card's title in sentence case after "The": "The Diwali diya", not "The Diwali Diya". */
function seasonalTitle(def: StickerDef): string {
  const season = SEASON_NAMES[def.key] ?? '';
  const rest = def.name.slice(season.length).toLowerCase();
  return `The ${season}${rest}`;
}

type Body = Pick<StickerCardData, 'head' | 'pill' | 'info'> & Partial<Pick<StickerCardData, 'title' | 'badge'>>;

/** The workout's total as the pill ("You have lifted 9,420 lb"), or "Workout done" for a bodyweight workout. */
function liftedBody(ctx: CardContext, info: CardTextPart[]): Body {
  return ctx.volumeKg > 0 ? { head: 'You have lifted', pill: total(ctx), info } : { head: 'You did it', pill: 'Workout done', info };
}

function weightBody(key: string, def: StickerDef | undefined, ctx: CardContext): Body {
  const ref = cardReferenceKg(key);
  const parts = ref ? equivalenceParts(ctx.volumeKg, ref, def?.name ?? key, ctx.units).parts : [];
  return liftedBody(ctx, parts);
}

function specialBody(def: StickerDef, ctx: CardContext): Body {
  const req = def.requirement;
  switch (def.kind) {
    case 'milestone': {
      const n = req && 'value' in req ? req.value : 0;
      return { head: 'You have done', pill: count(n, 'workout', 'workouts'), info: [plain('For reaching '), bold(count(n, 'workout', 'workouts')), plain(`.${nextUp(def) ?? ''}`)] };
    }
    case 'pr': {
      const n = req && 'value' in req ? req.value : 0;
      if (n === 1) {
        const ref = cardReferenceKg(def.key);
        const why = plain('For your first personal best!');
        const compare = ref ? equivalenceParts(ctx.volumeKg, ref, def.name, ctx.units, { lead: 'you' }).parts : [];
        if (ctx.volumeKg > 0 && compare.length) {
          const [first, ...rest] = compare;
          return { head: 'You have lifted', pill: total(ctx), info: [plain(`${why.text} ${first.text}`), ...rest] };
        }
        return { head: 'Your first', pill: 'Personal best', info: [why] };
      }
      return { head: 'You have set', pill: count(n, 'personal best', 'personal bests'), info: [plain('For your '), bold(`${ordinal(n)} personal best`), plain(`.${nextUp(def) ?? ''}`)] };
    }
    case 'first': {
      const f = FIRSTS[def.key];
      if (!f) return { head: 'Your first', pill: def.name, info: [plain(def.fact)] };
      return { head: 'Your first', pill: f.pill, info: f.fact ? [...f.info, plain(` ${def.fact}`)] : f.info };
    }
    case 'seasonal': {
      const season = SEASON_NAMES[def.key] ?? def.name;
      return {
        head: 'You trained for',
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
  return {
    head: 'Your streak',
    pill: count(stop.week, 'week', 'weeks'),
    info: [bold(`Week ${stop.week}`), plain(` of your journey.${next && nextName ? ` Next stop: the ${nextName} at week ${next.week}.` : ''}`)],
  };
}

function finish(key: string, def: StickerDef | undefined, body: Body, extra: Pick<StickerCardData, 'shiny' | 'gold' | 'badge' | 'sub'>): StickerCardData {
  const card: Omit<StickerCardData, 'label'> = {
    stickerKey: key,
    title: body.title ?? titleOf(key, def),
    head: body.head,
    pill: body.pill,
    info: body.info,
    ...extra,
    badge: body.badge === undefined ? extra.badge : body.badge,
  };
  return { ...card, label: cardLabel(card) };
}

/** The card for a sticker a workout just earned (the reveal, the summary, and the saved image). */
export function workoutStickerCard(src: CardSource, ctx: CardContext): StickerCardData {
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
        head: 'You completed',
        pill: sets > 0 ? count(sets, 'set', 'sets') : 'A workout',
        info: [plain('For finishing '), bold(min > 1 ? `${min} or more sets` : '1 set'), plain(` in a workout. ${def.fact}`)],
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
      const lines = req ? countLines(req, ctx.units) : null;
      const reason = req ? legendReason(req, ctx.units) : [];
      body = lines ? { ...lines, info: reason } : liftedBody(ctx, reason);
      break;
    }
    case 'rare': {
      badge = { lines: ['RARE', 'FIND!'], gold: false };
      const lines = req ? countLines(req, ctx.units) : null;
      const reason = req ? rareReason(req, ctx.units) : [];
      body = lines ? { ...lines, info: reason } : liftedBody(ctx, reason);
      break;
    }
    case 'drop':
      badge = { lines: ['SURPRISE!'], gold: false };
      body = liftedBody(ctx, [plain('A surprise visitor. It turns up '), bold('at random'), plain(' after a workout.')]);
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
    { head: 'From my Zoo book', pill: `${item.name} ×${item.count}`, info: [plain(item.fact)], title },
    { shiny: item.shiny, gold: def?.kind === 'legend' || def?.gold === true, badge: null, sub: date ? `First earned ${date}` : null },
  );
}

/** The info row as one string. */
export function cardInfoText(card: Pick<StickerCardData, 'info'>): string {
  return card.info.map((p) => p.text).join('');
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
