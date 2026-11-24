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
