/**
 * Android cuts off what a line is too short for, so the "g" in "Sign in" lost its tail. Playfair Display is 1.333 of the
 * font size tall (ascender 1.082, descender 0.251).
 */
export function serifLineHeight(size: number, lineHeight: number): number {
  return Math.max(lineHeight, Math.ceil(size * 1.334));
}
