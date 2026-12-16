export type Units = 'kg' | 'lb';
export type DistanceUnit = 'km' | 'mi';

export const KG_PER_LB = 0.45359237;
export const M_PER_MILE = 1609.344;

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
}

/** Number as text with at most `decimals` places and no trailing zeros. */
function trim(value: number, decimals: number): string {
  return String(round(value, decimals));
}

/** Converts a displayed weight to kilograms, rounded to 3 decimals (numeric(7,3)). */
export function toKg(value: number, unit: Units): number {
  return round(unit === 'lb' ? value * KG_PER_LB : value, 3);
}

/** How close (in lb) a stored weight must sit to an exact half pound to count as a half pound someone typed. */
const HALF_LB_TOLERANCE = 0.01;

/**
 * Stored kilograms as pounds: whole pounds, except a half pound someone typed (102.5 lb, stored 46.493 kg)
 * reads back as 102.5. Only a value within 0.01 lb of an exact .5 keeps the half, so a converted 60 kg
 * (132.28 lb) still shows as 132, never 132.5.
 */
function kgToLb(kg: number): number {
  const lb = kg / KG_PER_LB;
  const half = Math.floor(lb) + 0.5;
  return Math.abs(lb - half) <= HALF_LB_TOLERANCE ? half : round(lb, 0);
}

/** Converts stored kilograms to the display unit: whole (or typed half) pounds, or kilograms to 1 decimal. */
export function fromKg(kg: number, unit: Units): number {
  return unit === 'lb' ? kgToLb(kg) : round(kg, 1);
}

/**
 * The number an editable weight box shows. kg: the stored value to 3 decimals, so 61.25 typed stays 61.25.
 * lb: fromKg, so 135 lb (stored 61.235 kg) reads back as 135 and a typed 102.5 lb as 102.5.
 */
export function kgToInput(kg: number, unit: Units): number {
  return unit === 'kg' ? round(kg, 3) : fromKg(kg, unit);
}

/**
 * Thousands grouped with commas ("1,540", "12,345.5"). A regex rather than toLocaleString, so the phone (Hermes) and
 * the dashboard (Workers) always print the same text.
 */
export function groupThousands(text: string): string {
  const [whole = '', fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** toKg keeps 3 decimals, so a pound weight is at most half a gram-step (0.0005 kg) off, stored or still unrounded. */
const ENTERED_IN_LB_TOLERANCE_KG = 0.0005 + 1e-9;

/**
 * True when a stored weight was entered in pounds: it is exactly what toKg keeps (3 decimals) for a whole or half
 * pound, so a kg weight that only sits close (53.75 kg against 118.5 lb = 53.751) is not. A typed kg weight on the
 * 0.05 kg grid can match exactly too (47.4 kg = 104.5 lb); it counts as pounds only for a 2.5 lb plate step
 * (320 lb = 145.15 kg).
 */
function enteredInLb(kg: number): boolean {
  const lb = Math.round((kg / KG_PER_LB) * 2) / 2;
  if (Math.abs(lb * KG_PER_LB - kg) > ENTERED_IN_LB_TOLERANCE_KG) return false;
  const onKgGrid = Math.abs(kg * 20 - Math.round(kg * 20)) < 1e-9;
  return !onKgGrid || lb % 2.5 === 0;
}

/**
 * The number a weight shows as, display only (never for an input or a sum; the stored value is untouched): a weight
 * entered in lb and viewed in kg goes to the nearest 0.5 kg (35 lb → 16 kg, 60 lb → 27 kg); one entered in kg and
 * viewed in lb to the nearest pound (fromKg already does that); anything else as fromKg reads it.
 */
export function displayWeight(kg: number, unit: Units): number {
  if (unit === 'kg' && enteredInLb(kg)) return Math.round(kg * 2) / 2;
  return fromKg(kg, unit);
}

/**
 * The weight a logger pre-fills, stored in kg: the number displayWeight shows, in the client's own unit, so ticking the
 * pre-fill logs what they actually loaded (an lb plan viewed in kg: 35 lb -> 16 kg). A kg weight viewed in kg that
 * wasn't entered in lb stays exact (61.25 stays 61.25). Idempotent, so a logged value pre-fills itself again.
 */
export function prefillWeightKg(kg: number, unit: Units): number {
  if (unit === 'kg') return enteredInLb(kg) ? Math.round(kg * 2) / 2 : kg;
  return toKg(fromKg(kg, 'lb'), 'lb');
}

/**
 * Whether formatWeight reads weights through displayWeight. The client app turns it on at start (weight-wording.ts);
 * the coach site leaves it off and keeps "15.9 kg".
 */
let roundedDisplay = false;

export function setWeightDisplayRounding(on: boolean): void {
  roundedDisplay = on;
}

/** One weight in the viewer's units, thousands grouped: "61.2 kg", "135 lb", "1,000 lb". */
export function formatWeight(kg: number, units: UnitsLike): string {
  const unit = weightUnitOf(units);
  if (!Number.isFinite(kg)) return '—';
  return `${groupThousands(trim(roundedDisplay ? displayWeight(kg, unit) : fromKg(kg, unit), 1))} ${unit}`;
}

/**
 * A total (a workout's volume) in the viewer's units as a whole number, thousands grouped: "1,540 lb", "698 kg".
 * Rounded once, from the unrounded conversion.
 */
/** What follows a per-side weight: "60 lb / side". The number is the plates on one side, never a total. */
export const PER_SIDE_SUFFIX = ' / side';
/** What follows a dumbbell or kettlebell exercise's weight: "8 lb each", the weight of one dumbbell (WB4). */
export const EACH_SUFFIX = ' each';

/**
 * How an app words a weight_per_side weight. Build 13: weight_per_side now means PER DUMBBELL, and the client app says
 * "35 lb each" ('each'); the coach site passes `each` per exercise instead (from its equipment). Each app sets it once
 * at start.
 */
export type PerSideWording = 'side' | 'each';
let perSideWording: PerSideWording = 'side';

export function setPerSideWording(wording: PerSideWording): void {
  perSideWording = wording;
}

/** What follows a weight_per_side weight in this app: " / side" or " each". */
export function perSideSuffix(): string {
  return perSideWording === 'each' ? EACH_SUFFIX : PER_SIDE_SUFFIX;
}

/**
 * The weight unit as a header or box label shows it: "lb", or for weight_per_side "lb / side" or "lb each". `each`
 * (a dumbbell or kettlebell exercise, see weightIsEach) defaults to the app's wording (setPerSideWording).
 */
export function weightUnitLabel(prefs: UnitsLike, weightPerSide?: boolean | null, each: boolean = perSideWording === 'each'): string {
  const units = weightUnitOf(prefs);
  if (weightPerSide !== true) return units;
  return `${units}${each ? EACH_SUFFIX : PER_SIDE_SUFFIX}`;
}

/**
 * "60 lb", or for weight_per_side "60 lb / side" or "8 lb each" (`each`, defaulting to the app's wording). No
 * conversion: the number as entered.
 */
export function formatSideWeight(kg: number, units: UnitsLike, weightPerSide?: boolean | null, each: boolean = perSideWording === 'each'): string {
  if (weightPerSide !== true) return formatWeight(kg, units);
  return `${formatWeight(kg, units)}${each ? EACH_SUFFIX : PER_SIDE_SUFFIX}`;
}

export function formatTotalWeight(kg: number, units: UnitsLike): string {
  const unit = weightUnitOf(units);
  return `${groupThousands(String(Math.round(unit === 'lb' ? kg / KG_PER_LB : kg)))} ${unit}`;
}

/**
 * Both display units: the weight unit (profiles.units) and the distance unit (profiles.distance_unit, resolved by
 * resolveDistanceUnit). Separate, so a lifter can use pounds for the bar and kilometres for a run.
 */
export interface UnitPrefs {
  readonly weight: Units;
  readonly distance: DistanceUnit;
}

/**
 * What display helpers take: the weight unit alone (distance then follows the old rule, kg -> km, lb -> mi) or both
 * preferences. Callers passing 'kg' / 'lb' keep working unchanged, but a screen that shows distances must pass both
 * (guarded by distance-units-guard.test.ts in apps/mobile and apps/web).
 */
export type UnitsLike = Units | UnitPrefs;

/** The weight unit of either form. */
export function weightUnitOf(units: UnitsLike): Units {
  return typeof units === 'string' ? units : units.weight;
}

/** The distance unit to show: the explicit preference when given, otherwise the old rule (kg -> km, lb -> mi). */
export function distanceUnitFor(units: UnitsLike): DistanceUnit {
  if (typeof units !== 'string') return units.distance;
  return units === 'kg' ? 'km' : 'mi';
}

/**
 * Regions whose everyday distances are in miles (ISO 3166 codes): the US and its territories, the UK, Liberia and
 * Myanmar. Everywhere else (India included) uses kilometres.
 */
const MILE_REGIONS: ReadonlySet<string> = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'GB', 'LR', 'MM']);

/** The distance unit a region uses, or null when the region is unknown ('IN' -> km, 'US' -> mi). */
export function regionDistanceUnit(region: string | null | undefined): DistanceUnit | null {
  const r = region?.trim().toUpperCase();
  if (!r || !/^[A-Z]{2}$/.test(r)) return null;
  return MILE_REGIONS.has(r) ? 'mi' : 'km';
}

/**
 * Which distance unit to show, in order:
 * 1. the person's explicit choice (profiles.distance_unit), when it is 'km' or 'mi';
 * 2. else the device's region, when the app knows it (the phone passes it; the coach site does not);
 * 3. else the old rule from the weight unit: kg -> km, lb -> mi.
 * Display only: distances are always stored in metres.
 */
export function resolveDistanceUnit(saved: string | null | undefined, weight: Units, region?: string | null): DistanceUnit {
  if (saved === 'km' || saved === 'mi') return saved;
  return regionDistanceUnit(region) ?? distanceUnitFor(weight);
}

/** Both display units from the saved values (see resolveDistanceUnit for the distance fallback). */
export function unitPrefs(weight: Units, savedDistance: string | null | undefined, region?: string | null): UnitPrefs {
  return { weight, distance: resolveDistanceUnit(savedDistance, weight, region) };
}

/** Converts a displayed distance to metres, rounded to 2 decimals. */
export function toMeters(value: number, unit: DistanceUnit): number {
  return round(unit === 'km' ? value * 1000 : value * M_PER_MILE, 2);
}

/** Converts stored metres to km or miles for an input, rounded to 2 decimals. */
export function fromMeters(m: number, unit: DistanceUnit): number {
  return round(unit === 'km' ? m / 1000 : m / M_PER_MILE, 2);
}

/** A distance in the viewer's distance unit: "400 m", "5 km", "3.11 mi". */
export function formatDistance(m: number, units: UnitsLike): string {
  if (distanceUnitFor(units) === 'km') {
    // Rounded first, so 999.996 m reads "1 km", not "1000 m".
    return round(m, 2) < 1000 ? `${trim(m, 2)} m` : `${trim(m / 1000, 2)} km`;
  }
  return `${trim(m / M_PER_MILE, 2)} mi`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h === 0) return `${m}:${ss}`;
  return `${h}:${String(m).padStart(2, '0')}:${ss}`;
}

/** Seconds as a clock for inputs: '0:45', '1:30', '1:02:05'. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = String(total % 60).padStart(2, '0');
  return h === 0 ? `${m}:${ss}` : `${h}:${String(m).padStart(2, '0')}:${ss}`;
}

/**
 * Reads a typed clock as seconds. Blank text is null (no value); text it cannot read is NaN.
 * - With a colon: '1:30', '0:45', '1:02:05'. Minutes and seconds after the first part must be below 60.
 * - Digits only, read like a microwave timer (the iPhone number pad has no ':' key): the last two digits are
 *   seconds and anything before them is minutes, so '130' is 1:30, '200' is 2:00 and '1000' is 10:00.
 *   One or two digits are plain seconds: '5' is 0:05, '45' is 0:45 and '90' is 1:30.
 *   Leading zeros are dropped first, so '090' is 90 s and '0130' is 1:30.
 *   Three or more digits whose last two are 60 or more ('190', '1275') are NaN: they could mean several times,
 *   so the box shows them as invalid and nothing is saved rather than guessing.
 * A result too big to count exactly (a very long string) is NaN. Callers apply their own max (rest 3600 s).
 */
/**
 * What a time box shows while digits are typed on the number pad (it has no ':' key): the colon goes in by itself,
 * microwave style, so '130' shows '1:30' and '1005' shows '10:05'. One or two digits stay as typed (seconds). Anything
 * but digits is dropped, so a deleted colon or a pasted '1:30' reads the same. parseClock reads every result.
 */
export function clockTyping(text: string): string {
  const d = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return d.length <= 2 ? d : `${d.slice(0, -2)}:${d.slice(-2)}`;
}

export function parseClock(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  if (/^\d+$/.test(t)) {
    const d = t.replace(/^0+(?=\d)/, '');
    if (d.length <= 2) return Number(d);
    const secs = Number(d.slice(-2));
    const total = Number(d.slice(0, -2)) * 60 + secs;
    return secs >= 60 || !Number.isSafeInteger(total) ? NaN : total;
  }
  const parts = t.split(':');
  if (parts.length > 3 || !parts.every((p, i) => /^\d*$/.test(p) && (i === 0 ? p !== '' : true))) return NaN;
  const nums = parts.map((p) => (p === '' ? 0 : Number(p)));
  if (nums.slice(1).some((n) => n >= 60)) return NaN;
  const total = nums.reduce((acc, n) => acc * 60 + n, 0);
  return Number.isSafeInteger(total) ? total : NaN;
}
