import { resolveDistanceUnit, type DistanceUnit, type UnitPrefs, type Units } from '@caltracker/shared';

type ProfileUnits = { units?: string | null; distance_unit?: string | null } | null | undefined;

/**
 * The coach's display units from their profile row: weight (kg/lb, lb when unknown, as before), their own km/mi choice
 * (null when never chosen) and both together. The website has no device region, so an unchosen distance follows
 * kg/lb as it always has (resolveDistanceUnit).
 */
export function coachUnits(profile: ProfileUnits): { units: Units; distanceUnit: DistanceUnit | null; unitPrefs: UnitPrefs } {
  const units: Units = profile?.units === 'kg' ? 'kg' : 'lb';
  const saved = profile?.distance_unit;
  const distanceUnit: DistanceUnit | null = saved === 'km' || saved === 'mi' ? saved : null;
  return { units, distanceUnit, unitPrefs: { weight: units, distance: resolveDistanceUnit(distanceUnit, units) } };
}

