/** USDA brands arrive in capitals ("BETTER'N PEANUT BUTTER"). Show them Title Case; a brand that already has lower-case letters is left alone. */
export function tidyBrand(brand: string | null | undefined): string | null {
  const b = brand?.trim();
  if (!b) return null;
  if (b !== b.toUpperCase()) return b;
  // Capitalise only the first letter of the string and after whitespace, "&" or "-": never after an apostrophe (BETTER'N -> Better'n).
  return b.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}
