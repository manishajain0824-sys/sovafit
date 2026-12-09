import { addDays } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import type { Units } from '../units/units';
import { formatMetricValue, isDailyTotalKey, metricToDisplay } from './catalogue';
import type { AnyMetricDefinition, MetricKey } from './catalogue';
import { metricDailyEntries } from './summary';
import type { MetricEntry } from './summary';

/**
 * What an opened metric says about itself (owner-approved mock-up "HRV meaning", 8 Dec 2026): "What this is" (two
 * fixed lines per built-in metric), "Your trend" (one sentence worked out from the person's own entries) and, for
 * resting heart rate, VO2 max and body fat only, "Typical for your age" from published population data. No AI text,
 * no medical claims: every sentence is fixed copy or a number from the entries or a cited table.
 */

/** Two plain lines per built-in metric: what it is, then how to read it. Coach-made metrics have none. */
export const METRIC_MEANING: Record<MetricKey, readonly [string, string]> = {
  weight_kg: [
    'How much you weigh. It moves up and down from day to day with water, food and salt.',
    'Averages over a week or more show the direction better than any single day.',
  ],
  body_fat_pct: [
    'The share of your weight that is fat.',
    'Scales, InBody and other scans each measure it differently, so compare readings from the same device.',
  ],
  smm_kg: [
    'The weight of the muscles you move with, measured by an InBody scan.',
    'Compare scans taken the same way, ideally at the same time of day.',
  ],
  vo2_max: [
    'How much oxygen your body can use during hard exercise, for each kilo you weigh. It is a common measure of fitness.',
    'Apple Watch estimates it from outdoor walks, runs and hikes, so it updates after those.',
  ],
  waist_cm: [
    'The distance around your waist.',
    'Measure at the same spot each time, for example at the belly button after breathing out.',
  ],
  resting_hr_bpm: [
    'How many times your heart beats a minute while you are at rest.',
    'It can run higher after hard training, a short night, a cold or caffeine.',
  ],
  steps_count: [
    'How many steps you take in a day, counted by your iPhone or Apple Watch.',
    'Today’s number keeps growing until the day is over, so it isn’t counted in your trend yet.',
  ],
  sleep_hours: [
    'How long you slept each night, as recorded in Apple Health. Only time asleep counts, not time in bed.',
    'A watch worn in bed records it more fully than a phone.',
  ],
  resp_rate_bpm: [
    'How many breaths you take a minute. Apple Watch measures it while you sleep.',
    'It tends to stay steady from night to night, so compare it with your own past numbers.',
  ],
  lean_mass_kg: [
    'Your weight minus fat, as estimated in Apple Health. It includes muscle, bone, organs and water.',
    'It isn’t the same as InBody muscle mass, so the two numbers differ.',
  ],
  hrv_ms: [
    'How much the time between your heartbeats varies. It tends to be higher when you’re well rested.',
    'It differs a lot from person to person, so compare it with your own past numbers.',
  ],
};

/** The "What this is" lines of a metric, or null for a coach's own metric. */
export function metricMeaning(def: Pick<AnyMetricDefinition, 'key' | 'custom'>): readonly [string, string] | null {
  if (def.custom) return null;
  return METRIC_MEANING[def.key as MetricKey] ?? null;
}

// ---- Your trend ---------------------------------------------------------------------------------------------------

/** A short window needs this many days with a value in it, and in the window before, to compare averages. */
const WEEK_MIN_DAYS = 3;
const MONTH_MIN_DAYS = 2;
/**
 * Sleep is dated by the day you wake up on, so today's value is last night: counted in the trend from this hour (local),
 * once the night is over. Before it, the night may still be going on, so the windows end on yesterday.
 */
export const SLEEP_NIGHT_OVER_HOUR = 10;

function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * "Your trend": one sentence from the person's own entries (one value per day, the one the day shows).
 * - Values on most days: "7-day average 47 ms, up 3 ms on the 7 days before."
 * - Fewer: the same over 30 days.
 * - Fewer still: "Latest 70.5 kg, down 1.2 kg since your entry on 12 Nov."
 * A daily total leaves today's running total out (steps: the windows end on yesterday). Sleep counts today's value,
 * last night, once the night is over (`nowHour` at or after SLEEP_NIGHT_OVER_HOUR). Null with nothing to say (no
 * complete values).
 */
export function metricTrendLine(
  entries: readonly MetricEntry<string>[],
  def: AnyMetricDefinition,
  units: Units,
  today: IsoDate,
  formatDay: (d: IsoDate) => string,
  /** The local hour now (0–23). */
  nowHour: number,
): string | null {
  const nightOver = def.key === 'sleep_hours' && nowHour >= SLEEP_NIGHT_OVER_HOUR;
  const partial = isDailyTotalKey(def.key) && !nightOver;
  const end = partial ? addDays(today, -1) : today;
  const daily = metricDailyEntries(entries, def.key).filter((e) => e.measuredOn <= end);
  if (daily.length === 0) return null;
  const fmt = (stored: number) => formatMetricValue(def, stored, units);
  const between = (from: IsoDate, to: IsoDate) => daily.filter((e) => e.measuredOn > from && e.measuredOn <= to).map((e) => e.value);

  for (const [days, min] of [[7, WEEK_MIN_DAYS], [30, MONTH_MIN_DAYS]] as const) {
    const cur = between(addDays(end, -days), end);
    if (cur.length < min) continue;
    const prev = between(addDays(end, -2 * days), addDays(end, -days));
    const head = `${days}-day average ${fmt(mean(cur))}`;
    if (prev.length < min) return `${head}.`;
    return `${head}, ${changeWords(def, mean(cur) - mean(prev), units)} the ${days} days before.`;
  }

  const last = daily.at(-1)!;
  const before = daily.at(-2);
  if (!before) return `One ${partial ? 'full day' : 'entry'} so far, ${fmt(last.value)}. Your trend shows once there are more.`;
  return `Latest ${fmt(last.value)}, ${changeWords(def, last.value - before.value, units, 'since')} your entry on ${formatDay(before.measuredOn)}.`;
}

/** "up 3 ms on", "down 1.2 kg since", or "about the same as" when the change rounds to nothing in the viewer's units. */
function changeWords(def: AnyMetricDefinition, storedDiff: number, units: Units, joiner: 'on' | 'since' = 'on'): string {
  const shown = metricToDisplay(def, storedDiff, units);
  if (shown === 0) return 'about the same as';
  return `${shown > 0 ? 'up' : 'down'} ${formatMetricValue(def, Math.abs(storedDiff), units)} ${joiner}`;
}

// ---- Typical for your age -----------------------------------------------------------------------------------------

/** The only metrics with a typical range (owner, 8 Dec): none for HRV, sleep, steps or the rest. */
export const TYPICAL_RANGE_KEYS = ['resting_hr_bpm', 'vo2_max', 'body_fat_pct'] as const;
export type TypicalRangeKey = (typeof TYPICAL_RANGE_KEYS)[number];
export type TypicalSex = 'female' | 'male';

export function hasTypicalRange(key: string): key is TypicalRangeKey {
  return (TYPICAL_RANGE_KEYS as readonly string[]).includes(key);
}

/** One age band: [first age, last age (inclusive)], then the middle half (25th–75th percentile) for women and men. */
type Band = { from: number; to: number; female: [number, number]; male: [number, number] };

interface TypicalTable {
  bands: readonly Band[];
  source: string;
}

/**
 * The tables. "Typical" is the middle half of people of that age and sex in the study (25th to 75th percentile), never
 * "healthy" or a diagnosis.
 */
const TYPICAL: Record<TypicalRangeKey, TypicalTable> = {
  // Ostchega Y, Porter KS, Hughes J, Dillon CF, Nwankwo T. Resting pulse rate reference data for children,
  // adolescents, and adults: United States, 1999–2008. National Health Statistics Reports no. 41, NCHS, 24 Aug 2011.
  // Tables 2 (males) and 3 (females), 25th and 75th percentiles, beats/min. US NHANES, seated 60-second radial pulse,
  // people with a condition or medicine affecting pulse rate left out. 16–19 is the report's youngest band to cover 18.
  resting_hr_bpm: {
    bands: [
      { from: 18, to: 19, female: [69, 85], male: [61, 78] }, // the report's 16–19 row
      { from: 20, to: 39, female: [66, 82], male: [61, 76] },
      { from: 40, to: 59, female: [64, 79], male: [61, 77] },
      { from: 60, to: 79, female: [64, 78], male: [60, 75] },
      { from: 80, to: 200, female: [64, 77], male: [61, 78] },
    ],
    source:
      'Source: Ostchega et al., National Health Statistics Reports no. 41 (CDC, 2011): US adults’ seated pulse, middle half. Watch resting heart rate often reads lower.',
  },
  // Kaminsky LA, Arena R, Myers J. Reference standards for cardiorespiratory fitness measured with cardiopulmonary
  // exercise testing: data from the Fitness Registry and the Importance of Exercise National Database (FRIEND).
  // Mayo Clin Proc 2015;90(11):1515–1523. Table 3, FRIEND rows, 25th and 75th percentiles, mL/kg/min (7,783 treadmill
  // tests with measured VO2 max, US adults free of known heart disease). No band under 20 or over 79.
  vo2_max: {
    bands: [
      { from: 20, to: 29, female: [30.5, 44.7], male: [40.1, 55.2] },
      { from: 30, to: 39, female: [25.3, 36.1], male: [35.9, 49.2] },
      { from: 40, to: 49, female: [22.1, 32.4], male: [31.9, 45.0] },
      { from: 50, to: 59, female: [19.9, 27.6], male: [27.1, 39.7] },
      { from: 60, to: 69, female: [17.2, 23.8], male: [23.7, 34.5] },
      { from: 70, to: 79, female: [15.6, 20.8], male: [20.4, 30.4] },
    ],
    source:
      'Source: Kaminsky et al., Mayo Clinic Proceedings 2015 (FRIEND registry, 7,783 treadmill tests), middle half. Watch estimates can differ from a lab test.',
  },
  // Borrud LG, Flegal KM, Looker AC, Everhart JE, Harris TB, Shepherd JA. Body composition data for individuals 8 years
  // of age and older: U.S. population, 1999–2004. Vital Health Stat 11(250), NCHS, 2010. Table 3, all race and
  // ethnicity, 25th and 75th percentiles of total percentage body fat by whole-body DXA. 16–19 covers 18 and 19.
  body_fat_pct: {
    bands: [
      { from: 18, to: 19, female: [30.0, 39.2], male: [17.0, 27.5] }, // the report's 16–19 row
      { from: 20, to: 39, female: [32.5, 42.9], male: [21.2, 30.4] },
      { from: 40, to: 59, female: [36.4, 45.1], male: [25.2, 32.2] },
      { from: 60, to: 79, female: [38.9, 46.2], male: [27.3, 34.4] },
      { from: 80, to: 200, female: [36.9, 44.4], male: [27.3, 33.9] },
    ],
    source:
      'Source: Borrud et al., Vital and Health Statistics 11(250) (CDC, 2010): US adults’ DXA scans, middle half. Scales and InBody can read differently.',
  },
};

export interface TypicalRange {
  /** "20–39", "80+". */
  band: string;
  /** Women first, then men; only one when the person's sex is known. */
  rows: { sex: TypicalSex; low: number; high: number }[];
  source: string;
}

/** The typical range for someone of this age (and sex, when known), or null when the source has no band for the age. */
export function typicalRange(key: TypicalRangeKey, age: number, sex: TypicalSex | null = null): TypicalRange | null {
  const table = TYPICAL[key];
  const band = table.bands.find((b) => age >= b.from && age <= b.to);
  if (!band) return null;
  const sexes: TypicalSex[] = sex ? [sex] : ['female', 'male'];
  return {
    band: band.to >= 200 ? `${band.from}+` : `${band.from}–${band.to}`,
    rows: sexes.map((s) => ({ sex: s, low: band[s][0], high: band[s][1] })),
    source: table.source,
  };
}

/**
 * The "Typical for your age" lines: "The middle half of women aged 20–39 measure 66–82 bpm." (one line per sex), or
 * a line saying the source has no band for the age. Values are in the metric's own units (bpm, mL/kg/min, %).
 */
export function typicalRangeLines(key: TypicalRangeKey, def: AnyMetricDefinition, age: number, sex: TypicalSex | null = null): { lines: string[]; source: string } {
  const r = typicalRange(key, age, sex);
  if (!r) return { lines: ['The study this range comes from has no figures for your age.'], source: TYPICAL[key].source };
  const num = (n: number) => n.toFixed(def.decimals);
  return {
    lines: r.rows.map(
      (row) => `The middle half of ${row.sex === 'female' ? 'women' : 'men'} aged ${r.band} measure ${num(row.low)}–${formatMetricValue(def, row.high, 'kg')}.`,
    ),
    source: r.source,
  };
}

/** Shown in place of the range when the date of birth isn't known. */
export const TYPICAL_NEEDS_DOB = 'Add your date of birth to see typical ranges for your age.';
