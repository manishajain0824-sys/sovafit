import type { ColourTable } from './scan';

const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\(.*\))$/i;
type Both = { light: string; dark: string };
const isBoth = (v: unknown): v is Both => typeof v === 'object' && v !== null && 'light' in v && 'dark' in v;

/**
 * Every named colour theme.ts exports (`palette.ink`, `photoCard.bg`, `white`, `segmentOnText`…) with its Light and
 * Dark value. Pass theme.ts loaded with dynamicColor mocked to return `{ light, dark }` (see the tests).
 */
export function colourTable(theme: Record<string, unknown>): ColourTable {
  const table: ColourTable = {};
  const add = (name: string, v: unknown) => {
    if (isBoth(v)) table[name] = { light: v.light, dark: v.dark, label: name };
    else if (typeof v === 'string' && COLOUR.test(v)) table[name] = { light: v, dark: v, label: name };
  };
  for (const [name, v] of Object.entries(theme)) {
    add(name, v);
    if (typeof v === 'object' && v !== null && !isBoth(v)) for (const [k, inner] of Object.entries(v)) add(`${name}.${k}`, inner);
  }
  return table;
}
