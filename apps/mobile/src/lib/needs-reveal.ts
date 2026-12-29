type Span = { y: number; height: number };

/** Whether something is out of view, or cut, in its scroll area (both measured in the window; under a point is rounding). */
export function needsReveal(thing: Span, area: Span): boolean {
  return thing.y < area.y - 1 || thing.y + thing.height > area.y + area.height + 1;
}
