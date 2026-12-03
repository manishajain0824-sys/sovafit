// Tells every screen showing weights that the client switched kg/lb, so they all update at once
// (each screen reads units with its own useUnits hook).
import type { DistanceUnit, Units } from '@caltracker/shared';

type Listener = (userId: string, units: Units) => void;
const listeners = new Set<Listener>();

export function subscribeUnits(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishUnits(userId: string, units: Units): void {
  for (const l of [...listeners]) l(userId, units);
}

// The same for the km/mi choice (separate from kg/lb since profiles.distance_unit).
type DistanceListener = (userId: string, distanceUnit: DistanceUnit) => void;
const distanceListeners = new Set<DistanceListener>();

export function subscribeDistanceUnit(listener: DistanceListener): () => void {
  distanceListeners.add(listener);
  return () => {
    distanceListeners.delete(listener);
  };
}

export function publishDistanceUnit(userId: string, distanceUnit: DistanceUnit): void {
  for (const l of [...distanceListeners]) l(userId, distanceUnit);
}
