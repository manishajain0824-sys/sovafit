// The one shared look (docs/plans design-system-unification, owner decisions 10 Dec 2026): copper marks, warm hairline
// edges, soft lift, one page glow, status colours muted into the palette. Values are the ones the progress recap (#297)
// and the refreshed lift already draw, moved here so every screen and the kit read one source. Plain strings: React
// Native shadows, SVG and CSS custom properties all take them.

/** Brand copper: MARKS only (bars, lines, icons, edges, underline). Words use `copperText` (#A84920 Light, light copper on Dark). */
export const copper = '#B8734F';

/** Card lift: a 1 px edge plus a soft, low shadow. Never a glow, never on floating buttons. */
export const elevation = {
  light: {
    card: '0px 1px 2px rgba(74, 48, 24, 0.04), 0px 8px 18px -12px rgba(74, 48, 24, 0.12)',
    feature: '0px 2px 4px rgba(25, 26, 25, 0.08), 0px 12px 24px -16px rgba(25, 26, 25, 0.26)',
  },
  dark: {
    card: '0px 1px 2px rgba(0, 0, 0, 0.24), 0px 8px 20px -14px rgba(0, 0, 0, 0.47)',
    feature: '0px 1px 2px rgba(0, 0, 0, 0.27), 0px 12px 28px -16px rgba(0, 0, 0, 0.55)',
  },
} as const;

/** 1 px card edges: the warm hairline, the feature card's copper edge, and a selected card's copper edge (1.5 px). */
export const edge = {
  light: { hairline: 'rgba(184, 115, 79, 0.24)', copper: 'rgba(184, 115, 79, 0.6)', selected: copper },
  dark: { hairline: '#39332E', copper: 'rgba(184, 115, 79, 0.7)', selected: copper },
  width: 1,
  selectedWidth: 1.5,
} as const;

/** Card fills the kit draws (the refreshed look): page, standard card, feature card, inset tile, chip, selected tint. */
export const surface = {
  light: { page: '#F1E7DC', card: '#FFFCF7', feature: '#1F1C1A', inset: '#F3E8DC', chip: '#EFE5DA', selected: '#F3E3D6' },
  dark: { page: '#121211', card: '#201E1C', feature: '#302A26', inset: '#2A2622', chip: '#332E2A', selected: '#3A2A20' },
} as const;

/** The ONE soft radial copper glow per screen, in the page's top-right corner. */
export const glow = {
  light: { color: '#D98A5A', opacity: 0.3 },
  dark: { color: copper, opacity: 0.22 },
} as const;

/** The 40 px rounded-square badge that leads icon cards (icon 22, line 1.75), and the 20 px inline icon. */
export const iconBadge = { size: 40, radius: 12, icon: 22, stroke: 1.75, inline: 20, tint: 'rgba(184, 115, 79, 0.14)' } as const;

type Tone = { bg: string; fg: string };
/**
 * Muted status colours. `up`/`down`/`same`/`first`: the recap's progress pills (a step back is coral, never alarm red).
 * Pills are for cards (>= 1.15 : 1 off the card colour); on the bare Light page they are faint, so put them in a card.
 * `done`/`partial`/`none`: adherence (all done / some / none). Every fg is >= 4.5 : 1 on its bg (test/look.test.ts).
 */
export const status = {
  light: {
    up: { bg: '#DCE6F2', fg: '#1E3A5C' },
    down: { bg: '#F5D9CF', fg: '#7C2F1E' },
    same: { bg: '#EFE5DA', fg: '#4F463F' },
    first: { bg: '#F3E3D6', fg: '#8E4423' },
    done: { bg: '#DFE8D6', fg: '#2F5130' },
    partial: { bg: '#F6E2C8', fg: '#7A4A12' },
    none: { bg: '#E9E1D8', fg: '#5F5750' },
  },
  dark: {
    up: { bg: '#253444', fg: '#BCD3EE' },
    down: { bg: '#43271F', fg: '#F1B8A6' },
    same: { bg: '#332E2A', fg: '#D9CEC3' },
    first: { bg: '#3A2A20', fg: '#D49A73' },
    done: { bg: '#27342A', fg: '#B5D3AE' },
    partial: { bg: '#3D2E1C', fg: '#E8BC85' },
    none: { bg: '#332E2A', fg: '#BDB1A5' },
  },
} as const satisfies Record<'light' | 'dark', Record<string, Tone>>;
export type StatusTone = keyof (typeof status)['light'];
