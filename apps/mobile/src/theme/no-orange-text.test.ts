import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Light-theme refresh (approved mockup, 3 Dec 2026): primary, brand and meter are the bright orange #D96828, which is
// 3.4 : 1 on the card and 2.9 : 1 on the page, so it is never a TEXT colour (fills, progress, icons and the selected tab
// icon only). Orange words use copperText (the burnt orange, 5.6 : 1). smallPrimary and dinoTag are button fills.
// Dark-theme refresh (approved mockup, 3 Dec 2026): the same rule in Dark. primary is button copper #9A5835 (3.0 : 1 on
// the card) and brand/meter #B8734F (4.4 : 1 on the card, 4.1 : 1 on the elevated card): fills, icons, bars and edges
// only. Copper words use copperText (#D49A73, 6.3 : 1 or better). The dark refresh's copper fills and edges
// (primaryPressed, chipOnEdge, inkChipEdge, segmentOnEdge, currentEdge, the dark extras) are never text either.
//
// Checked, through the TypeScript syntax tree (so ternaries and `a ?? b` count every branch):
// - style objects: `color: …`;
// - navigation options: `tabBarActiveTintColor`, `tabBarInactiveTintColor` (the tab labels take that colour);
// - JSX props `color={…}` / `tintColor={…}`, except on icons, spinners and SVG shapes (graphics, 3 : 1).
const SRC = join(__dirname, '..');
const ORANGE =
  /\b(?:(?:palette|colors|theme\.colors|c|REFRESH_DARK|REFRESH_LIGHT)\.(?:primary|brand|meter)|smallPrimary|dinoTag|primaryPressed|chipOnEdge|inkChipEdge|segmentOnEdge|currentEdge|inkSwitchTrack|(?:REFRESH_EXTRA_DARK|XD)\.(?:smallPrimary|primaryPressed|selectedEdge|copperEdge))\b/;
const TEXT_KEYS = new Set(['color', 'tabBarActiveTintColor', 'tabBarInactiveTintColor']);
const COLOUR_PROPS = new Set(['color', 'tintColor']);
/** Elements whose `color` prop paints a graphic, not words. */
const GRAPHIC_TAG = /(?:Icon|Glyph|Spinner)$|^(?:Svg|Path|Circle|Rect|Line|Polyline|ActivityIndicator|Icon)$/;

/**
 * Reviewed exceptions: `file: what`. Only glyph marks that are not words, held to the 3 : 1 graphics rule (bright
 * orange is 3.4 : 1 on the white day tiles they sit on).
 */
const ALLOWED = new Set([
  'app/(app)/(tabs)/workouts.tsx: pip', // the ● under a planned day in the week strip
  'components/food/day-strip.tsx: pip', // the ● under a day with meals in Food's strip
]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Every orange-as-text use in one source file, as `where: what` lines (`what` is the allowlist name). */
export function orangeText(file: string, source: string): Array<{ key: string; where: string }> {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: Array<{ key: string; where: string }> = [];
  const add = (node: ts.Node, what: string) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    hits.push({ key: `${file}: ${what}`, where: `${file}:${line}: ${node.getText().replace(/\s+/g, ' ').slice(0, 120)}` });
  };
  /** The key of the object literal this property sits in, inside a StyleSheet (`pip: { color: … }` → "pip"). */
  const styleKey = (p: ts.Node): string => {
    const obj = p.parent;
    const owner = obj?.parent;
    return owner && ts.isPropertyAssignment(owner) && (ts.isIdentifier(owner.name) || ts.isStringLiteral(owner.name)) ? owner.name.text : '?';
  };
  const visit = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && TEXT_KEYS.has(n.name.text) && ORANGE.test(n.initializer.getText())) {
      add(n, n.name.text === 'color' ? styleKey(n) : n.name.text);
    }
    if (ts.isJsxAttribute(n) && ts.isIdentifier(n.name) && COLOUR_PROPS.has(n.name.text) && n.initializer && ORANGE.test(n.initializer.getText())) {
      const el = n.parent.parent;
      const tag = ts.isJsxOpeningElement(el) || ts.isJsxSelfClosingElement(el) ? el.tagName.getText() : '';
      if (!GRAPHIC_TAG.test(tag)) add(n, `<${tag} ${n.name.text}>`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

it('never uses the bright orange (primary, brand, meter) or a small-button fill as a text colour', () => {
  const hits = files(SRC)
    .flatMap((f) => orangeText(relative(SRC, f), readFileSync(f, 'utf8')))
    .filter(({ key }) => !ALLOWED.has(key))
    .map(({ where }) => where);
  expect(hits).toEqual([]);
  // Parses every source file with the TypeScript compiler: ~1 s locally, but it hit vitest's 5 s default on loaded CI runners.
}, 30_000);

it('catches the patterns it is meant to (styles, ternaries, JSX colour props, tab-bar tints)', () => {
  const bad = [
    "const s = StyleSheet.create({ label: { color: palette.primary } });",
    "const a = <Text style={{ color: on ? colors.brand : colors.text }} />;",
    "const b = <Overline color={palette.meter}>Hi</Overline>;",
    "const c = <Overline color={x ?? smallPrimary}>Hi</Overline>;",
    "const o = { tabBarActiveTintColor: colors.primary };",
    // Dark-theme refresh fills and edges.
    "const s = StyleSheet.create({ label: { color: chipOnEdge } });",
    "const s = StyleSheet.create({ label: { color: primaryPressed } });",
    "const a = <Text style={{ color: REFRESH_EXTRA_DARK.selectedEdge }} />;",
    "const b = <Overline color={REFRESH_DARK.brand}>Hi</Overline>;",
  ];
  for (const src of bad) expect(orangeText('x.tsx', src)).toHaveLength(1);
  const ok = [
    "const s = StyleSheet.create({ fill: { backgroundColor: palette.primary } });",
    "const s = StyleSheet.create({ link: { color: palette.copperText } });",
    "const a = <Svg stroke={palette.brand} />;",
    "const b = <TrendIcon color={colors.primary} />;",
    "const c = <ActivityIndicator color={palette.brand} />;",
    "const o = { tabBarActiveTintColor: colors.copperText };",
    "const s = StyleSheet.create({ on: { backgroundColor: chipOnFill, borderColor: chipOnEdge }, t: { color: chipOnText } });",
    "const d = <TabIcon color={darkRefresh ? colors.brand : c2} />;",
  ];
  for (const src of ok) expect(orangeText('x.tsx', src)).toEqual([]);
});
