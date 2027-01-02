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
  /** DT-1: the word/link accent (Dark #E27D3D, Light Deep Slate #4E6275). Same value as `copperText`, the name new code uses. */
  | 'accentText'
  /** Captions, placeholders (Stone, AA on Light). */
  | 'text3'
  /** PRs, key values (bold): Dark #E27D3D, Light #4E6275. */
  | 'highlight'
  | 'primary'
  | 'primaryHover'
  | 'primaryPressed'
  | 'onPressed'
  | 'selectedTint'
  | 'selectedEdge'
  /** Input and 44 px control outlines (3 : 1 on the surfaces they sit on). */
  | 'controlEdge'
  | 'focusRing'
  | 'disabledText'
  | 'disabledBg'
  /** Skeleton / loading fill. */
  | 'loading'
  /** Progress / empty-state track (painter v5): Dark #33363A, Light #E6EBEF. */
  | 'track'
  /** Sidebar / tab bar surface (painter v5): Dark #121415, Light #FFFFFF. */
  | 'side'
  /** Chart: current series fill, and the lighter line/dot colour for series on Dark. */
  | 'dataSlate'
  | 'dataSlateLine'
  /** Chart series 1-4 (macros, categories): never brand colours. Same as exercise1-4. */
  | 'data1'
  | 'data2'
  | 'data3'
  | 'data4'
  /** Program progression chart (owner 12 Dec): weight line = Dark primary copper, Light deep copper; reps line = Dark warm cream, Light slate blue. */
  | 'chartWeight'
  | 'chartReps'
  /** Planner muscle coverage (functional green / red, not brand). */
  | 'coverageCovered'
  | 'coverageMissing'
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
  /** Under a goal in the meal plan's week columns (▼): the agreed drawing's blue (Light a step darker, for text contrast). */
  | 'under'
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
  bg: '#F0F0ED', // Warm Moonstone
  card: '#FFFFFF', // Soft Ivory
  fill: '#F6F6F4', // Pale Stone
  text: '#292D32', // Sumi Charcoal
  text2: '#41464B', // Graphite
  text3: '#63676C', // captions (Stone #777A7D fails AA: icons and large text only)
  copperText: '#4E6275', // Deep Slate: links, active tab, accent words (was copper)
  accentText: '#4E6275',
  highlight: '#4E6275',
  primary: '#4E6275', // Deep Slate (white on Slate #687D91 is only 4.26)
  primaryHover: '#5A6E82',
  primaryPressed: '#3F5061',
  onPressed: '#FFFFFF',
  onPrimary: '#FFFFFF',
  brand: '#687D91', // Slate Blue: marks only, never small text
  meter: '#687D91',
  line: '#7E8A96',
  controlEdge: '#7E8A96',
  focusRing: '#4E6275',
  divider: '#DCE2E6', // Silver Mist
  selected: '#4E6275',
  onSelected: '#FFFFFF',
  selectedTint: '#E6EBEF', // Mist Blue (with the 1.5 px selectedEdge: colour alone is 1.2 : 1)
  selectedEdge: '#687D91',
  disabledText: '#B9BEC2',
  disabledBg: '#F6F6F4',
  loading: '#E6EBEF',
  track: '#E6EBEF',
  side: '#FFFFFF',
  dataSlate: '#4E6275',
  dataSlateLine: '#7E8A96',
  data1: '#173E73', // blue
  data2: '#A85B00', // orange
  data3: '#007A80', // teal
  data4: '#4F4700', // olive
  chartWeight: '#8E5030', // deep copper
  chartReps: '#4E6275', // slate blue
  coverageCovered: '#397146',
  coverageMissing: '#A8432F',
  mine: '#E6EBEF',
  // Status colours live apart from brand (sage good, coral bad; warning gold; info cool blue-grey). Each is >= 4.5 : 1
  // on the page, card and Pale Stone fill and on its own tint.
  success: '#2F6F43',
  successText: '#2F6F43',
  successBg: '#DDEBE1',
  onSuccess: '#FFFFFF',
  warning: '#7A5210',
  warningBg: '#F1E8D3',
  info: '#3F6482',
  infoBg: '#E1EAF2',
  under: '#2a66cc',
  error: '#A8432F',
  errorBg: '#F4DFDA',
  onError: '#FFFFFF',
  heroStart: '#FFFFFF',
  heroEnd: '#FFFFFF',
  heroGlow: '#FFFFFF',
  scrim: 'rgba(41, 45, 50, 0.45)',
  onBrand: '#0B0C0D',
  brandDot: '#FFFFFF',
  logoMark: '#8E5030', // the Sova owl in the logo: deep copper on light (logo unchanged)
  qrLight: '#FFFFFF',
  photoCard: '#292D32',
  photoCardEdge: 'transparent',
  onPhoto: '#F0F0ED',
  onPhoto2: '#B9BEC2',
  photoPrimary: '#7F97AD',
  onPhotoPrimary: '#17191B',
  photoLine: '#8A939B',
  exercise1: '#173E73', // blue
  exercise2: '#A85B00', // orange (white numeral 5.0 : 1)
  exercise3: '#007A80', // teal
  exercise4: '#4F4700', // olive
  onExercise: '#FFFFFF',
  mapSkin: '#E3E5E7',
  mapOutline: '#7E8A96',
  mapRegion: '#CBD1D6',
  mapOver: '#B24A3A',
  mapUnderBg: '#E1EAF2',
  mapNormal: '#DDEBE1',
  mapNormalLine: '#2F6F43',
};

const dark: Roles = {
  bg: '#17191B', // Obsidian
  card: '#232527', // Charcoal
  fill: '#2C2E30', // Iron Stone
  text: '#F3E9DE', // Warm Sand
  text2: '#C9C0B7', // Stone
  text3: '#C9C0B7',
  copperText: '#D77E47',
  accentText: '#D77E47',
  highlight: '#E27D3D',
  primary: '#E27D3D',
  primaryHover: '#EB9157',
  primaryPressed: '#8E5030', // Deep Copper
  onPressed: '#FFFFFF',
  onPrimary: '#17191B', // Obsidian (white on #E27D3D is only 2.9)
  brand: '#E27D3D',
  meter: '#E27D3D',
  line: '#7B7F83',
  controlEdge: '#7B7F83',
  focusRing: '#E27D3D',
  divider: '#303234',
  selected: '#E27D3D',
  onSelected: '#17191B',
  selectedTint: '#3A2F28', // Copper 16% over the card
  selectedEdge: '#E27D3D',
  disabledText: '#777A7D',
  disabledBg: '#2C2E30',
  loading: '#2C2E30',
  track: '#33363A',
  side: '#121415',
  dataSlate: '#4E6275', // fills only (2.4 : 1 on the card as a line)
  dataSlateLine: '#7F97AD',
  data1: '#4E98E6',
  data2: '#DB8A34',
  data3: '#5EEAD4',
  data4: '#F0E27C',
  chartWeight: '#E27D3D', // primary copper
  chartReps: '#DBC6B4', // warm cream
  coverageCovered: '#6FBF8A',
  coverageMissing: '#E07A6A',
  mine: '#3A2F28',
  success: '#6FBF8A',
  successText: '#6FBF8A',
  successBg: '#25312A',
  onSuccess: '#17191B',
  warning: '#D9B26A',
  warningBg: '#332D22',
  info: '#8FB0CC',
  infoBg: '#232E37',
  under: '#6fa8ff',
  error: '#E07A6A',
  errorBg: '#36282A',
  onError: '#17191B',
  heroStart: '#232527',
  heroEnd: '#232527',
  heroGlow: '#232527',
  scrim: 'rgba(0, 0, 0, 0.6)',
  onBrand: '#17191B',
  brandDot: '#DBC6B4',
  logoMark: '#B8734F', // brand copper on dark (the dark lockup: copper owl, ivory wordmark)
  qrLight: '#FFFFFF',
  photoCard: '#2C2E30',
  photoCardEdge: 'rgba(219, 198, 180, 0.14)',
  onPhoto: '#DBC6B4',
  onPhoto2: '#B9B1A9',
  photoPrimary: '#E27D3D',
  onPhotoPrimary: '#17191B',
  photoLine: '#7B7F83',
  exercise1: '#4E98E6', // blue
  exercise2: '#DB8A34', // orange
  exercise3: '#5EEAD4', // teal
  exercise4: '#F0E27C', // yellow
  onExercise: '#17191B',
  mapSkin: '#2C2E30',
  mapOutline: '#7B7F83',
  mapRegion: '#3A3D40',
  mapOver: '#E07A6A',
  mapUnderBg: '#232E37',
  mapNormal: '#25312A',
  mapNormalLine: '#6FBF8A',
};

export const colors: { light: Record<ColorToken, string>; dark: Record<ColorToken, string> } = {
  light: withAliases(light),
  dark: withAliases(dark),
};

export type ThemeName = keyof typeof colors;

/** Whose-recipe tag (Luis, 31 Dec 2026): blue for the coach, yellow for members and "You". */
export const recipeTagColors = {
  light: { coach: { bg: '#CFE0F0', text: '#234A6B', edge: '#9DBBD6' }, member: { bg: '#F7E3A1', text: '#5E430B', edge: '#DDBE62' } },
  dark: { coach: { bg: '#2B4258', text: '#BBD7F0', edge: '#486888' }, member: { bg: '#4D3F1D', text: '#F5D584', edge: '#7D6830' } },
} as const;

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
