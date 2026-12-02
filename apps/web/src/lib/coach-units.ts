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

/**
 * What the profile form writes to profiles.distance_unit. The form always shows a distance unit; a coach who never
 * chose one and leaves it on what kg/lb would give stays "not chosen" (null), so saving the form never pins a choice
 * they didn't make. Anything else is saved as their choice.
 */
export function distanceToSave(saved: DistanceUnit | null, weight: Units, shown: DistanceUnit): DistanceUnit | null {
  return saved === null && shown === resolveDistanceUnit(null, weight) ? null : shown;
}
