import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useSyncExternalStore } from 'react';
import { Appearance as NativeAppearance, Platform } from 'react-native';
import { DEFAULT_APPEARANCE, type Appearance } from '@caltracker/design-tokens';
import { overrideFor, readAppearance, writeAppearance } from './appearance';
import { pinDynamicColors } from './dynamic-color';
import { needsRedraw, pinFor, type Shown } from './pin-colors';

let current: Appearance = DEFAULT_APPEARANCE.app;
/** Goes up each time the screens already drawn must be drawn again (see useAppearanceKey). */
let generation = 0;
const listeners = new Set<() => void>();

/**
 * The native override for a choice. Android is always Light until a real Android dark mode ships (useTheme's
 * schemeFor says why), so its native views (alerts, pickers, keyboard) never go dark either.
 */
export function nativeOverrideFor(a: Appearance, os: string): 'light' | 'dark' | 'auto' {
  return os === 'android' ? 'light' : overrideFor(a);
}

/** The pin in force and the theme on screen. With Match my phone, the theme comes from the phone. */
function shown(a: Appearance): Shown {
  const pin = pinFor(overrideFor(a));
  if (Platform.OS === 'android') return { pin, scheme: 'light' };
  return { pin, scheme: pin ?? (NativeAppearance.getColorScheme() === 'dark' ? 'dark' : 'light') };
}

/**
 * Applies a choice natively and pins every theme colour to it (see pinDynamicColors), then tells every screen. When
 * what's on screen can't follow by itself (needsRedraw), the navigator's key moves on and the screens are drawn again.
 */
function apply(next: Appearance): void {
  const before = shown(current);
  current = next;
  pinDynamicColors(pinFor(overrideFor(next)));
  NativeAppearance.setColorScheme(nativeOverrideFor(next, Platform.OS));
  if (needsRedraw(before, shown(next))) generation += 1;
  listeners.forEach((l) => l());
}

/** Applies a choice at once (the whole app redraws in the new theme), remembers it on this phone and tells every screen. */
export async function setAppearance(next: Appearance): Promise<void> {
  apply(next);
  await writeAppearance(AsyncStorage, next);
}

/**
 * Called once at start (root layout), before the first screen is drawn. If reading it outlasts the splash's timeout
 * and screens are already up, they're told too (and redrawn if needed), like a change in Settings.
 */
export async function loadAppearance(): Promise<Appearance> {
  apply(await readAppearance(AsyncStorage));
  return current;
}

/**
 * Redraws the screens already drawn (the navigator's key moves on), for another in-place colour change: the light-theme
 * refresh switching on or off (light-refresh.ts). Navigation state lives above the navigator, so screens stay put.
 */
export function redrawScreens(): void {
  generation += 1;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Use as the `key` of the signed-in screens' navigator: it changes when an Appearance change needs the screens drawn
 * again. Why: pinDynamicColors changes the shared colour objects in place, and React Native only sends a prop to iOS
 * when its value is a different object, so a screen already on show keeps the colours it was drawn with (Light → Dark
 * in Settings left Settings and the screens under it in Light until they were left; owner report, 2 Dec 2026). It
 * moves on whenever the pin or the theme on screen changes (needsRedraw says why both). Navigation state lives above
 * the navigator, so every screen stays where it was.
 */
export function useAppearanceKey(): number {
  return useSyncExternalStore(subscribe, () => generation);
}

/** The Appearance setting (Match my phone / Light / Dark) and a setter that applies it at once, with no Save. */
export function useAppearance(): [Appearance, (next: Appearance) => void] {
  const value = useSyncExternalStore(subscribe, () => current);
  const set = useCallback((next: Appearance) => void setAppearance(next), []);
  return [value, set];
}
