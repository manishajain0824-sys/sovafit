// The client's display units for the logging screen, kept on the phone so weights read right without signal.
// Shows the saved value at once, then refreshes it from the profile.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { unitPrefs, type DistanceUnit, type UnitPrefs, type Units } from '@caltracker/shared';
import { within } from './active-log-logic';
import { deviceRegion } from './device-region';
import { useSession } from './session';
import { createSharedRead } from './shared-read';
import { publishDistanceUnit, publishUnits, subscribeDistanceUnit, subscribeUnits } from './units-bus';
import { fetchMyDistanceUnit, fetchMyUnits, setMyDistanceUnit, setMyUnits } from './workouts-api';

const key = (userId: string) => `caltracker.units.${userId}`;
/** Poor signal must not hold the logging screen on a spinner: after this, use the saved value or lb. */
const UNITS_WAIT_MS = 4000;

// In-memory copies shared by every screen's hook (each used to read the profile on its own: ~7 reads per app open).
// Per user; cleared on sign-out and dropped when the unit is saved. The 60 s limit lets a change made elsewhere in.
const SHARED_MS = 60_000;
const unitsRead = createSharedRead<Units>(SHARED_MS);
const distanceRead = createSharedRead<DistanceUnit | null>(SHARED_MS);

/** Null until known. New accounts default to lb, so that is the fallback when nothing can be read. */
export function useUnits(): Units | null {
  const userId = useSession().session?.user.id ?? null;
  const [units, setUnits] = useState<Units | null>(null);

  useEffect(() => {
    if (!userId) {
      unitsRead.clear();
      distanceRead.clear();
      return;
    }
    let alive = true;
    void (async () => {
      let known = false;
      try {
        const saved = await AsyncStorage.getItem(key(userId));
        if (alive && (saved === 'kg' || saved === 'lb')) {
          setUnits(saved);
          known = true;
        }
      } catch {
        // fall through to the network
      }
      const fetching = unitsRead.get(userId, fetchMyUnits);
      // A slow answer still lands when it comes; the fallback only stops the wait.
      void fetching
        .then(async (fresh) => {
          if (!alive) return;
          setUnits(fresh);
          await AsyncStorage.setItem(key(userId), fresh);
        })
        .catch(() => undefined);
      const fresh = await within(fetching, UNITS_WAIT_MS);
      if (alive && fresh === null && !known) setUnits('lb');
    })();
    const off = subscribeUnits((who, next) => {
      if (alive && who === userId) setUnits(next);
    });
    return () => {
      alive = false;
      off();
    };
  }, [userId]);

  return units;
}

/** Saves a new kg/lb choice: on the profile, on the phone, and on every screen showing weights. */
export function useSaveUnits(): (units: Units) => Promise<void> {
  const userId = useSession().session?.user.id ?? null;
  return useCallback(
    async (units: Units) => {
      if (!userId) return;
      await setMyUnits(units);
      unitsRead.invalidate(userId);
      publishUnits(userId, units);
      await AsyncStorage.setItem(key(userId), units).catch(() => undefined);
    },
    [userId],
  );
}

const distanceKey = (userId: string) => `caltracker.distanceUnit.${userId}`;
/** What the phone keeps when the profile has no distance choice, so "never chose" is remembered offline too. */
const NOT_CHOSEN = 'none';

/**
 * The client's saved km/mi choice: undefined until known, null when they never chose one (then resolveDistanceUnit
 * works it out from the phone's region, then from kg/lb). Same cache-then-refresh pattern as useUnits.
 */
function useSavedDistanceUnit(): DistanceUnit | null | undefined {
  const userId = useSession().session?.user.id ?? null;
  const [saved, setSaved] = useState<DistanceUnit | null | undefined>(undefined);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void (async () => {
      try {
        const cached = await AsyncStorage.getItem(distanceKey(userId));
        if (alive && (cached === 'km' || cached === 'mi' || cached === NOT_CHOSEN)) setSaved(cached === NOT_CHOSEN ? null : cached);
      } catch {
        // fall through to the network
      }
      const fetching = distanceRead.get(userId, fetchMyDistanceUnit);
      // A slow answer still lands when it comes; the fallback only stops the wait.
      void fetching
        .then(async (fresh) => {
          if (!alive) return;
          setSaved(fresh);
          await AsyncStorage.setItem(distanceKey(userId), fresh ?? NOT_CHOSEN);
        })
        .catch(() => undefined);
      await within(fetching, UNITS_WAIT_MS);
      // No answer in time and nothing cached: treat as not chosen (derived), as before this setting existed.
      if (alive) setSaved((s) => (s === undefined ? null : s));
    })();
    const off = subscribeDistanceUnit((who, next) => {
      if (alive && who === userId) setSaved(next);
    });
    return () => {
      alive = false;
      off();
    };
  }, [userId]);

  return saved;
}

/**
 * Both display units, weight and distance, or null until known. Distance: the client's own km/mi choice, else the
 * phone's region (India -> km), else the old kg -> km / lb -> mi rule (resolveDistanceUnit in @caltracker/shared).
 */
export function useUnitPrefs(): UnitPrefs | null {
  const weight = useUnits();
  const saved = useSavedDistanceUnit();
  return useMemo(() => (weight === null || saved === undefined ? null : unitPrefs(weight, saved, deviceRegion())), [weight, saved]);
}

/** Saves a new km/mi choice: on the profile, on the phone, and on every screen showing distances. */
export function useSaveDistanceUnit(): (distanceUnit: DistanceUnit) => Promise<void> {
  const userId = useSession().session?.user.id ?? null;
  return useCallback(
    async (distanceUnit: DistanceUnit) => {
      if (!userId) return;
      await setMyDistanceUnit(distanceUnit);
      distanceRead.invalidate(userId);
      publishDistanceUnit(userId, distanceUnit);
      await AsyncStorage.setItem(distanceKey(userId), distanceUnit).catch(() => undefined);
    },
    [userId],
  );
}
