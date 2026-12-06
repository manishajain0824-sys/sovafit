/**
 * Colour tokens, one set per theme. Values are the PO-approved copper / ivory / obsidian palette (TH1 board,
 * 2026-11-23), contrast-checked in test/contrast.test.ts.
 *
 * Two groups of names:
 * - Theme roles (TH1): bg, card, fill, text, text2, copperText, primary, onPrimary, brand, meter, line, divider,
 *   selected, onSelected, mine, success…errorBg, hero*. New code uses these.
 * - Older names kept as aliases so the whole app switches theme at once without renaming ~2,000 call sites:
 *   ink = text, inkMuted = text2, surface = fill, border = divider, borderStrong = line, danger* = error*, the blues
 *   (pink/blue/drop/magenta*) = info or success tints, amber* = warning, celebrateBg/tape = warning tint.
 *   Lime is gone: "create" buttons are copper primary now (UI rules §2.1).
 */
export type ColorToken =
  // Theme roles (TH1)
  | 'bg'
  | 'card'
  | 'fill'
  | 'text'
  | 'text2'
  | 'copperText'
  | 'primary'
  | 'onPrimary'
  | 'brand'
  | 'meter'
  | 'line'
  | 'divider'
  | 'selected'
  | 'onSelected'
  | 'mine'
  | 'success'
  /** Done/success words and ✓ text. Same green as `success` (✓ circles, rail dots, done fills) since 2026-11-28. */
  | 'successText'
  | 'successBg'
  | 'onSuccess'
  | 'warning'
  | 'warningBg'
  | 'info'
  | 'infoBg'
  | 'error'
  | 'errorBg'
  | 'onError'
  | 'heroStart'
  | 'heroEnd'
  | 'heroGlow'
  | 'scrim'
  | 'onBrand'
  | 'brandDot'
  | 'logoMark'
  /** Behind a QR code (and its quiet zone): white in both themes, or a scanner can't read it on a dark page. */
  | 'qrLight'
  /**
   * The picture card (coach Home's "Run an assessment", 2026-12-02 option B): dark in BOTH themes, like the app's
   * Today workout photo card (apps/mobile theme.ts photoCard), so its words always sit on a dark fade over the picture.
   * In Dark the base is lifted a little and gets a thin light edge, so the card doesn't melt into the page.
   */
  | 'photoCard'
  | 'photoCardEdge'
  | 'onPhoto'
  | 'onPhoto2'
  | 'photoPrimary'
  | 'onPhotoPrimary'
  | 'photoLine'
  // Superset exercises, by their place in the superset (approved logger board, 2026-11-28): blue, orange, teal,
  // olive/yellow. Always shown with the exercise's number, never colour alone. No pink (PO rule).
  | 'exercise1'
  | 'exercise2'
  | 'exercise3'
  | 'exercise4'
  /** The number on an exercise's colour dot. */
  | 'onExercise'
  // Aliases (older names)
  | 'surface'
  | 'surfaceSidebar'
  | 'border'
  | 'borderStrong'
  | 'ink'
  | 'inkMuted'
  | 'pink'
  | 'blue'
  | 'drop'
  | 'magenta'
  | 'magentaDeep'
  | 'amber'
  | 'celebrateBg'
  | 'tape'
  | 'danger'
  | 'dangerDeep'
  | 'dangerBg'
  | 'amberDeep'
  // Body map (movement assessments, flags)
  | 'mapSkin'
  | 'mapOutline'
  | 'mapRegion'
  | 'mapOver'
  | 'mapUnderBg'
  | 'mapNormal'
  | 'mapNormalLine';

type Roles = Omit<
  Record<ColorToken, string>,
  | 'surface'
  | 'surfaceSidebar'
  | 'border'
  | 'borderStrong'
  | 'ink'
  | 'inkMuted'
  | 'pink'
  | 'blue'
  | 'drop'
  | 'magenta'
  | 'magentaDeep'
  | 'amber'
  | 'celebrateBg'
  | 'tape'
  | 'danger'
  | 'dangerDeep'
  | 'dangerBg'
  | 'amberDeep'
>;

/** The older names, resolved from a theme's roles. Same mapping in both themes. */
function withAliases(r: Roles): Record<ColorToken, string> {
  return {
    ...r,
    surface: r.fill,
    surfaceSidebar: r.bg,
    border: r.divider,
    borderStrong: r.line,
    ink: r.text,
    inkMuted: r.text2,
    pink: r.infoBg,
    blue: r.infoBg,
    drop: r.successBg,
    magenta: r.info,
    magentaDeep: r.info,
    amber: r.warning,
    amberDeep: r.warning,
    celebrateBg: r.warningBg,
    tape: r.warningBg,
    danger: r.error,
    dangerDeep: r.error,
    dangerBg: r.errorBg,
  };
}

const light: Roles = {
  bg: '#F3E9DE', // Warm Ivory
  card: '#FBF6F0',
  fill: '#E8D8C8', // Pale Sand
  text: '#171717', // Obsidian
  text2: '#5F5750',
  copperText: '#8E5030',
  primary: '#8E5030',
  onPrimary: '#FFFFFF',
  brand: '#B8734F', // Burnished Copper: marks only, never small text on light
  meter: '#8E5030',
  line: '#857A71',
  divider: '#E2D3C3',
  selected: '#171717',
  onSelected: '#F3E9DE',
  mine: '#EBD7C6',
  // Status colours are a touch deeper than TH1 (#3F6B51 / #8A5A1E / #3A6585 / #A3443A) so they also pass 4.5:1 on
  // the sand fill (chips, quiet buttons, tiles), not only on the page and cards.
  // One done green for ✓ circles, rail dots and done fills (`success`) and done text (`successText`): the clearer,
  // more saturated green the coach asked for (2026-11-28; was sage #3C674E). 4.7 : 1 on the sand fill, 5.1 : 1 on the
  // live view's "on now" row (warningBg); the white ✓ on a filled circle is 6.6 : 1.
  success: '#1C6B37',
  successText: '#1C6B37',
  successBg: '#DCE7DF',
  onSuccess: '#FFFFFF',
  warning: '#82551C',
  warningBg: '#F3E0CF',
  info: '#386281',
  infoBg: '#DCE7F0',
  error: '#9C4138',
  errorBg: '#F3DAD6',
  onError: '#FFFFFF',
  heroStart: '#FBF6F0',
  heroEnd: '#F1E2D3',
  heroGlow: '#E9C9AE',
  scrim: 'rgba(23, 23, 23, 0.45)',
  onBrand: '#171717',
  brandDot: '#F3E9DE',
  logoMark: '#8E5030', // the Sova owl in the logo: deep copper on light
  qrLight: '#FFFFFF',
  photoCard: '#131211',
  photoCardEdge: 'transparent',
  onPhoto: '#F3E9DE',
  onPhoto2: '#B5ABA1',
  photoPrimary: '#B8734F',
  onPhotoPrimary: '#171717',
  photoLine: '#85796F',
  exercise1: '#173E73', // blue
  exercise2: '#A85B00', // orange (white numeral 5.0 : 1)
  exercise3: '#007A80', // teal
  exercise4: '#4F4700', // olive
  onExercise: '#FFFFFF',
  mapSkin: '#EADCCD',
  mapOutline: '#857A71',
  mapRegion: '#D6C3B0',
  mapOver: '#C0594D',
  mapUnderBg: '#DCE7F0',
  mapNormal: '#C9DDCF',
  mapNormalLine: '#3F6B51',
};

const dark: Roles = {
  bg: '#171717', // Obsidian
  card: '#292725', // Graphite
  fill: '#33302D',
  text: '#F3E9DE',
  text2: '#A69D94',
  copperText: '#D49A73',
  primary: '#B8734F',
  onPrimary: '#171717',
  brand: '#B8734F',
  meter: '#B8734F',
  line: '#85796F',
  divider: '#49423C',
  selected: '#F3E9DE',
  onSelected: '#171717',
  mine: '#4A3528',
  // Pale sage (#8FAE9B) was hard to read on the copper-tinted "on now" row: 6.5 : 1 there now, 8.9 : 1 on the page.
  // Fills and text share it; the Obsidian ✓ on a filled circle is 8.9 : 1.
  success: '#74C98A',
  successText: '#74C98A',
  successBg: '#2F3A33',
  onSuccess: '#171717',
  warning: '#D49A73',
  warningBg: '#3B2F26',
  info: '#9CBAD0',
  infoBg: '#2B343B',
  error: '#D9837A',
  errorBg: '#3C2826',
  onError: '#171717',
  heroStart: '#2E2A27',
  heroEnd: '#211F1D',
  heroGlow: '#7A4E36',
  scrim: 'rgba(0, 0, 0, 0.6)',
  onBrand: '#171717',
  brandDot: '#F3E9DE',
  logoMark: '#B8734F', // brand copper on dark (the dark lockup: copper owl, ivory wordmark)
  qrLight: '#FFFFFF',
  photoCard: '#1F1C1A',
  photoCardEdge: 'rgba(243, 233, 222, 0.14)',
  onPhoto: '#F3E9DE',
  onPhoto2: '#B5ABA1',
  photoPrimary: '#B8734F',
  onPhotoPrimary: '#171717',
  photoLine: '#85796F',
  exercise1: '#4E98E6', // blue
  exercise2: '#DB8A34', // orange
  exercise3: '#5EEAD4', // teal
  exercise4: '#F0E27C', // yellow
  onExercise: '#171717',
  mapSkin: '#3A3632',
  mapOutline: '#85796F',
  mapRegion: '#4F4842',
  mapOver: '#D9837A',
  mapUnderBg: '#2B343B',
  mapNormal: '#2F3A33',
  mapNormalLine: '#8FAE9B',
};

export const colors: { light: Record<ColorToken, string>; dark: Record<ColorToken, string> } = {
  light: withAliases(light),
  dark: withAliases(dark),
};

export type ThemeName = keyof typeof colors;

/** The superset exercise colours in order: exercise 1 … 4 (`--ct-exercise1` … `--ct-exercise4`). */
export const EXERCISE_COLOR_TOKENS = ['exercise1', 'exercise2', 'exercise3', 'exercise4'] as const satisfies readonly ColorToken[];

/** The appearance a person picks. 'system' follows the phone or computer. */
export type Appearance = 'system' | 'light' | 'dark';
export const APPEARANCES: readonly Appearance[] = ['system', 'light', 'dark'];

/** Defaults (PO, 2026-11-23): the client app follows the phone; the coach site starts dark. */
export const DEFAULT_APPEARANCE = { app: 'system', web: 'dark' } as const satisfies Record<string, Appearance>;

/** A stored value, or the default when it's missing or unknown. */
export function parseAppearance(value: unknown, fallback: Appearance): Appearance {
  return value === 'system' || value === 'light' || value === 'dark' ? value : fallback;
}

/** The theme to draw for an appearance, given what the device prefers. */
export function resolveTheme(appearance: Appearance, deviceScheme: ThemeName | null | undefined): ThemeName {
  if (appearance === 'light' || appearance === 'dark') return appearance;
  return deviceScheme === 'dark' ? 'dark' : 'light';
}
