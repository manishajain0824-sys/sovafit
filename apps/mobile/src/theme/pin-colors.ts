/** The theme the in-app Appearance setting forces, or null to follow the phone. */
export type Pin = 'light' | 'dark' | null;

/** A colour's light/dark pair with a pin applied: both halves the pinned theme's value, or the pair as made. */
export function pinnedPair(pair: { light: string; dark: string }, pin: Pin): { light: string; dark: string } {
  if (pin === null) return pair;
  const v = pair[pin];
  return { light: v, dark: v };
}

/** The pin for an Appearance override ('auto' follows the phone). */
export function pinFor(override: 'light' | 'dark' | 'auto'): Pin {
  return override === 'auto' ? null : override;
}

/** What the app is showing: the pin in force and the theme on screen. */
export type Shown = { pin: Pin; scheme: 'light' | 'dark' };

/**
 * Whether the screens already drawn must be drawn again after an Appearance change. Pinning changes the shared colour
 * objects in place, which never reaches a view already on screen, so a view keeps what it was drawn with:
 * - the theme on screen changed: yes (Light → Dark, or Dark → Match my phone on a light phone);
 * - the pin changed, even with the same theme on screen: yes, both ways.
 *   - Light/Dark → Match my phone: views drawn pinned would stay in that theme when the phone next switches.
 *   - Match my phone → Light/Dark: views drawn unpinned keep both halves, and iOS resolves some of them (borders, on a
 *     re-render) against the PHONE, not the app; so a dark phone on Match → Dark, then the phone turning Light at
 *     sunrise, would show light dividers in a Dark app (the reason pinning exists; build 13 review).
 * - nothing changed (the same choice again): no.
 */
export function needsRedraw(before: Shown, after: Shown): boolean {
  return before.pin !== after.pin || before.scheme !== after.scheme;
}
