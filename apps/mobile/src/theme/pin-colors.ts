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
 * - a pin was released (Light/Dark → Match my phone): yes, even with the same theme on screen, or those views would
 *   stay in it when the phone next switches;
 * - Match my phone → the theme already on screen: no. Views drawn unpinned hold both halves and iOS picks the right
 *   one from the app's theme, so nothing would change on screen.
 */
export function needsRedraw(before: Shown, after: Shown): boolean {
  return before.scheme !== after.scheme || (before.pin !== null && after.pin === null);
}
