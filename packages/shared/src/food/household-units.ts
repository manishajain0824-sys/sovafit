// Household measures per food region, in the local word plus an English hint ("1 katori (bowl)"). The app stays English.
// Grams are per food, never a constant: a unit here only names a measure; the grams come with each food's own serving data
// (`ServingOption = { label, grams }`, see nutrition/food-nutrients).

import type { ServingOption } from '../nutrition/food-nutrients';

export type RegionHouseholdUnit = { key: string; local: string; hint: string };
export type FoodRegionCode = 'IN' | 'BR' | 'TR';

export const REGION_HOUSEHOLD_UNITS: Readonly<Record<FoodRegionCode, readonly RegionHouseholdUnit[]>> = {
  IN: [
    { key: 'katori', local: 'katori', hint: 'bowl' },
    { key: 'roti', local: 'roti', hint: 'flatbread' },
    { key: 'piece', local: 'piece', hint: '' },
    { key: 'glass', local: 'glass', hint: '' },
    { key: 'ladle', local: 'ladle', hint: '' },
  ],
  BR: [
    { key: 'colher-de-sopa', local: 'colher de sopa', hint: 'tablespoon' },
    { key: 'xicara', local: 'xícara', hint: 'cup' },
    { key: 'concha', local: 'concha', hint: 'ladle' },
    { key: 'fatia', local: 'fatia', hint: 'slice' },
  ],
  TR: [
    { key: 'yemek-kasigi', local: 'yemek kaşığı', hint: 'tablespoon' },
    { key: 'su-bardagi', local: 'su bardağı', hint: 'glass' },
    { key: 'dilim', local: 'dilim', hint: 'slice' },
    { key: 'porsiyon', local: 'porsiyon', hint: 'portion' },
  ],
};

/** Units for a region code (case-insensitive); [] for a region with none. */
export function householdUnitsFor(region: string | null | undefined): readonly RegionHouseholdUnit[] {
  const code = (region ?? '').trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(REGION_HOUSEHOLD_UNITS, code) ? REGION_HOUSEHOLD_UNITS[code as FoodRegionCode] : [];
}

/** The unit label: local word + English hint when it differs ("katori (bowl)", "piece"). */
export function householdUnitLabel(unit: RegionHouseholdUnit): string {
  return unit.hint !== '' && unit.hint !== unit.local ? `${unit.local} (${unit.hint})` : unit.local;
}

/** The serving option for a unit of a food: `grams` for one unit, or null when grams is not a positive finite number. */
export function householdServing(unit: RegionHouseholdUnit, grams: number): ServingOption | null {
  if (!Number.isFinite(grams) || grams <= 0) return null;
  return { label: householdUnitLabel(unit), grams: Math.round(grams * 10) / 10 };
}

const FRACTIONS: ReadonlyArray<[number, string]> = [
  [0.25, '¼'],
  [0.5, '½'],
  [0.75, '¾'],
];

/** A count as shown next to a unit: 1, 2, ½, 1½, 2¾; anything else to at most 2 decimals. */
export function formatMeasureQty(qty: number): string {
  if (!Number.isFinite(qty) || qty < 0) return '0';
  const whole = Math.floor(qty);
  const frac = qty - whole;
  const f = FRACTIONS.find(([v]) => Math.abs(v - frac) < 0.001);
  if (f) return whole === 0 ? f[1] : `${whole}${f[1]}`;
  if (Math.abs(frac) < 0.001) return String(whole);
  return String(Math.round(qty * 100) / 100);
}

/** "1 katori (bowl)", "1½ concha (ladle)": quantity + a serving's label. */
export function formatMeasure(qty: number, label: string): string {
  return `${formatMeasureQty(qty)} ${label}`;
}

/** Grams for `qty` of a serving. */
export function measureGrams(qty: number, serving: ServingOption): number {
  return Math.round(qty * serving.grams * 10) / 10;
}
