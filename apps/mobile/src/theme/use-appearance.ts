import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Appearance as NativeAppearance } from 'react-native';
import { DEFAULT_APPEARANCE, type Appearance } from '@caltracker/design-tokens';
import { overrideFor, readAppearance, writeAppearance } from './appearance';
import { pinDynamicColors } from './dynamic-color';
import { pinFor } from './pin-colors';

/** Applies the override natively and pins every theme colour to it (see pinDynamicColors). */
function apply(a: Appearance): void {
  pinDynamicColors(pinFor(overrideFor(a)));
  NativeAppearance.setColorScheme(overrideFor(a));
}

let current: Appearance = DEFAULT_APPEARANCE.app;
const listeners = new Set<(a: Appearance) => void>();

/** Applies a choice at once (the whole app redraws in the new theme), remembers it on this phone and tells every screen. */
export async function setAppearance(next: Appearance): Promise<void> {
  current = next;
  apply(next);
  listeners.forEach((l) => l(next));
  await writeAppearance(AsyncStorage, next);
}

/** Called once at start (root layout), before the first screen is drawn. */
export async function loadAppearance(): Promise<Appearance> {
  current = await readAppearance(AsyncStorage);
  apply(current);
  return current;
}

/** The Appearance setting (Match my phone / Light / Dark) and a setter that applies it at once, with no Save. */
export function useAppearance(): [Appearance, (next: Appearance) => void] {
  const [value, setValue] = useState(current);
  useEffect(() => {
    listeners.add(setValue);
    setValue(current);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  const set = useCallback((next: Appearance) => void setAppearance(next), []);
  return [value, set];
}
