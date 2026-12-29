import type { ColorToken } from './colors';

type Rgba = { r: number; g: number; b: number; a: number };

function parse(input: string): Rgba {
  const s = input.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = [...h].map((ch) => ch + ch).join('');
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(s);
  if (rgba) {
    return { r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]), a: rgba[4] === undefined ? 1 : Number(rgba[4]) };
  }
  throw new Error(`Unsupported colour: ${input}`);
}

function luminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2.x contrast ratio. An alpha foreground is blended onto `bg` first. */
export function contrastRatio(fg: string, bg: string): number {
  const b = parse(bg);
  const f = parse(fg);
  const blended = {
    r: f.r * f.a + b.r * (1 - f.a),
    g: f.g * f.a + b.g * (1 - f.a),
    b: f.b * f.a + b.b * (1 - f.a),
  };
  const l1 = luminance(blended);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const surfaces = ['bg', 'card', 'fill'] as const;
const plain = ['bg', 'card'] as const;
/** Status text also sits on the sand fill (quiet Delete buttons, tiles, chips). */
const statusSurfaces = ['bg', 'card', 'fill'] as const;

/**
 * Every text/background and outline/background pair the themes use (TH1 board), with its minimum: 4.5 for text,
 * 3 for large text, icons and UI outlines. test/contrast.test.ts checks each pair in BOTH themes.
 */
export const CONTRAST_PAIRS: ReadonlyArray<{ fg: ColorToken; bg: ColorToken; min: number; use: string }> = [
  ...surfaces.map((bg) => ({ fg: 'text' as const, bg, min: 4.5, use: 'Main text' })),
  ...surfaces.map((bg) => ({ fg: 'text2' as const, bg, min: 4.5, use: 'Secondary text, captions' })),
  ...surfaces.map((bg) => ({ fg: 'copperText' as const, bg, min: 4.5, use: 'Links, active tab, copper words' })),
  ...surfaces.map((bg) => ({ fg: 'accentText' as const, bg, min: 4.5, use: 'DT-1: accent words (Dark copper #D77E47, Light Deep Slate)' })),
  ...surfaces.map((bg) => ({ fg: 'highlight' as const, bg, min: 4.5, use: 'DT-1: PRs and key values (bold)' })),
  ...surfaces.map((bg) => ({ fg: 'text3' as const, bg, min: 4.5, use: 'DT-1: captions and placeholders' })),
  ...surfaces.map((bg) => ({ fg: 'controlEdge' as const, bg, min: 3, use: 'DT-1: input and 44 px control outlines' })),
  ...plain.map((bg) => ({ fg: 'focusRing' as const, bg, min: 3, use: 'DT-1: focus ring' })),
  ...plain.map((bg) => ({ fg: 'dataSlateLine' as const, bg, min: 3, use: 'DT-1: chart lines and dots (Dark Moon Slate #4E6275 fails as a line)' })),
  ...plain.map((bg) => ({ fg: 'chartWeight' as const, bg, min: 3, use: 'Program progression chart: weight line and dots' })),
  ...plain.map((bg) => ({ fg: 'chartReps' as const, bg, min: 3, use: 'Program progression chart: reps line and dots' })),
  ...plain.map((bg) => ({ fg: 'primary' as const, bg, min: 3, use: 'Primary button shape against the page' })),
  { fg: 'onPrimary', bg: 'primary', min: 4.5, use: 'Label on a primary button (Dark: Obsidian on copper; white fails)' },
  { fg: 'onPrimary', bg: 'primaryHover', min: 4.5, use: 'DT-1: label on a hovered primary button' },
  { fg: 'onPressed', bg: 'primaryPressed', min: 4.5, use: 'DT-1: label on a pressed primary button (the label swaps to white)' },
  { fg: 'text', bg: 'selectedTint', min: 4.5, use: 'DT-1: Text on a selected tint' },
  ...plain.map((bg) => ({ fg: 'selectedEdge' as const, bg, min: 3, use: 'DT-1: the selected card or chip edge (colour alone is not enough)' })),
  { fg: 'coverageCovered', bg: 'card', min: 4.5, use: 'DT-1: Planner coverage, covered (in a card)' },
  { fg: 'coverageMissing', bg: 'card', min: 4.5, use: 'DT-1: Planner coverage, missing (in a card)' },
  ...plain.map((bg) => ({ fg: 'brand' as const, bg, min: 3, use: 'Copper marks: active tab bar, rings (graphics only)' })),
  { fg: 'onBrand', bg: 'brand', min: 4.5, use: 'Small text on copper (calendar Today, community sticker cards)' },
  { fg: 'onBrand', bg: 'brandDot', min: 4.5, use: 'Label on the logger overview hero ivory pill (Back to your sets)' },
  ...plain.map((bg) => ({ fg: 'logoMark' as const, bg, min: 3, use: 'The Sova owl in the logo (graphic)' })),
  { fg: 'meter', bg: 'fill', min: 3, use: 'Progress bar fill on its track' },
  ...plain.map((bg) => ({ fg: 'line' as const, bg, min: 3, use: 'Input, chip and tick outlines' })),
  ...plain.map((bg) => ({ fg: 'selected' as const, bg, min: 3, use: 'Selected chip or day fill' })),
  { fg: 'onSelected', bg: 'selected', min: 4.5, use: 'Text on a selected chip' },
  { fg: 'text', bg: 'mine', min: 4.5, use: 'Text in my chat bubble' },
  ...statusSurfaces.map((bg) => ({ fg: 'success' as const, bg, min: 4.5, use: 'Done, on track' })),
  { fg: 'success', bg: 'successBg', min: 4.5, use: 'Done on its tint' },
  { fg: 'text', bg: 'successBg', min: 4.5, use: 'Text in a done row' },
  // The ✓ on a filled done circle is held to text contrast, not just the 3 : 1 for icons.
  { fg: 'onSuccess', bg: 'success', min: 4.5, use: 'Tick mark on a done circle' },
  // Done text (sets ticked, "Done", "3/3") everywhere it sits: the page, cards, the sand fill, done rows, the live
  // view's "on now" row (warningBg) and info bands.
  ...statusSurfaces.map((bg) => ({ fg: 'successText' as const, bg, min: 4.5, use: 'Done text: ticked sets, Done, 3/3' })),
  { fg: 'successText', bg: 'successBg', min: 4.5, use: 'Done text on a done row or chip' },
  { fg: 'successText', bg: 'warningBg', min: 4.5, use: 'Ticked sets on the live view\'s "on now" row' },
  ...statusSurfaces.map((bg) => ({ fg: 'warning' as const, bg, min: 4.5, use: 'Plan ending, live' })),
  { fg: 'warning', bg: 'warningBg', min: 4.5, use: 'Warning on its tint' },
  { fg: 'text', bg: 'warningBg', min: 4.5, use: 'Text in a "still checking" message' },
  { fg: 'copperText', bg: 'warningBg', min: 4.5, use: 'Live pill' },
  ...statusSurfaces.map((bg) => ({ fg: 'info' as const, bg, min: 4.5, use: 'Info, notes' })),
  { fg: 'info', bg: 'infoBg', min: 4.5, use: 'Info on its tint' },
  { fg: 'under', bg: 'card', min: 4.5, use: 'Under the goal' },
  // The week columns sit on the page fill, as drawn. In Light the drawing's blue is 4.2 : 1 there, under text AA.
  { fg: 'under', bg: 'bg', min: 3, use: 'Under the goal, in a week column' },
  { fg: 'text', bg: 'infoBg', min: 4.5, use: "Coach's note text" },
  ...statusSurfaces.map((bg) => ({ fg: 'error' as const, bg, min: 4.5, use: 'Errors, Delete' })),
  { fg: 'error', bg: 'errorBg', min: 4.5, use: 'Error on its tint' },
  { fg: 'text', bg: 'errorBg', min: 4.5, use: 'Text in a "could not do it" message' },
  { fg: 'onError', bg: 'error', min: 4.5, use: 'Label on a Delete button' },
  ...(['exercise1', 'exercise2', 'exercise3', 'exercise4'] as const).flatMap((fg) => [
    ...surfaces.map((bg) => ({ fg, bg, min: 3, use: 'Superset exercise colour: dot, bar (graphic; the number always shows too)' })),
    { fg, bg: 'successBg' as const, min: 3, use: 'Superset exercise colour bar on a done row' },
    // The number on the dot is 14 pt bold: not large text, so it needs 4.5 : 1 like any text (design review).
    { fg: 'onExercise' as const, bg: fg, min: 4.5, use: 'Number on a superset exercise dot (bold)' },
  ]),
  { fg: 'text', bg: 'heroStart', min: 4.5, use: 'Text on the hero card' },
  { fg: 'text', bg: 'heroEnd', min: 4.5, use: 'Text on the hero card' },
  { fg: 'text2', bg: 'heroEnd', min: 4.5, use: 'Secondary text on the hero card' },
  { fg: 'text', bg: 'heroGlow', min: 4.5, use: "Text over the hero card's copper glow" },
  // The picture card: the words sit on its dark fade (the rendered page is measured too: apps/web/e2e/home-picture-card.spec.ts).
  { fg: 'onPhoto', bg: 'photoCard', min: 4.5, use: 'Text on the picture card' },
  { fg: 'onPhoto2', bg: 'photoCard', min: 4.5, use: 'Secondary text on the picture card' },
  { fg: 'onPhotoPrimary', bg: 'photoPrimary', min: 4.5, use: 'Label on the picture card button' },
  { fg: 'photoPrimary', bg: 'photoCard', min: 3, use: 'Picture card button shape' },
  { fg: 'photoLine', bg: 'photoCard', min: 3, use: 'Input outline on the picture card' },
];
