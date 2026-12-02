import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CONTRAST_ALLOWLIST } from './allowlist';
import { exportedSheets, scanSource, type ColourTable, type StyleInfo } from './scan';

// theme.ts builds its colours with dynamicColor(light, dark); here each one keeps both halves, so the scan can check
// every named colour (palette.*, photoCard.*, white, segmentOnText…) in both themes from the real source of truth.
vi.mock('../dynamic-color', () => ({
  dynamicColor: (light: string, dark: string) => ({ light, dark }),
  pinDynamicColors: () => {},
}));

const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\(.*\))$/i;
type Both = { light: string; dark: string };
const isBoth = (v: unknown): v is Both => typeof v === 'object' && v !== null && 'light' in v && 'dark' in v;

async function colourTable(): Promise<ColourTable> {
  const theme: Record<string, unknown> = await import('../theme');
  const table: ColourTable = {};
  const add = (name: string, v: unknown) => {
    if (isBoth(v)) table[name] = { ...v, label: name };
    else if (typeof v === 'string' && COLOUR.test(v)) table[name] = { light: v, dark: v, label: name };
  };
  for (const [name, v] of Object.entries(theme)) {
    add(name, v);
    if (typeof v === 'object' && v !== null && !isBoth(v)) for (const [k, inner] of Object.entries(v)) add(`${name}.${k}`, inner);
  }
  return table;
}

const SRC = join(__dirname, '..', '..');
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe('Light/Dark contrast scan', () => {
  it('catches an ink label on the ivory pill (the logger overview bug, build 13)', async () => {
    const table = await colourTable();
    const fixture = `
      const styles = StyleSheet.create({
        startPill: { minHeight: 48, backgroundColor: palette.brandDot },
        ink: { color: palette.ink },
      });
      export function Hero() {
        const { text } = useTheme();
        return (
          <Pressable style={({ pressed }) => [styles.startPill, pressed && { opacity: 0.75 }]}>
            <Text style={[text('button'), styles.ink]}>Back to your sets</Text>
          </Pressable>
        );
      }`;
    const hits = scanSource('fixture.tsx', fixture, table);
    expect(hits.map((h) => `${h.fg} on ${h.bg} (${h.mode})`)).toEqual(['palette.ink on palette.brandDot (dark)']);
  });

  it('catches a bare type role (its default ink) on the ivory pill too', async () => {
    const fixture = `<View style={{ backgroundColor: palette.brandDot }}><Text style={text('button')}>Go</Text></View>`;
    expect(scanSource('f.tsx', fixture, await colourTable()).map((h) => h.mode)).toEqual(['dark']);
  });

  it('catches mode text on a card that stays dark in Light (and theme colours from useTheme)', async () => {
    const fixture = `
      function Card() {
        const { colors } = useTheme();
        return <View style={{ backgroundColor: photoCard.bg }}><Text style={{ color: colors.text }}>Hi</Text><Icon color={palette.text2} /></View>;
      }`;
    const hits = scanSource('f.tsx', fixture, await colourTable());
    expect(hits.map((h) => `${h.fg} ${h.mode} ${h.min}`)).toEqual(['colors.text light 4.5', 'palette.text2 light 3']);
  });

  it('passes the right pairings', async () => {
    const fixture = `
      const styles = StyleSheet.create({ pill: { backgroundColor: palette.brandDot }, label: { color: palette.onBrand } });
      <View style={{ backgroundColor: palette.card }}>
        <Text style={text('body')}>a</Text>
        <Pressable style={styles.pill}><Text style={[text('button'), styles.label]}>b</Text></Pressable>
        <View style={{ backgroundColor: palette.primary }}><Text style={{ color: palette.onPrimary }}>c</Text></View>
        <View style={{ backgroundColor: palette.scrim }}><Text style={{ color: palette.ink }}>see-through: unknown</Text></View>
      </View>`;
    expect(scanSource('f.tsx', fixture, await colourTable())).toEqual([]);
  });

  it('finds no unreadable text in the app, in Light or Dark', async () => {
    const table = await colourTable();
    const all = files(SRC).map((f) => ({ rel: relative(SRC, f), source: readFileSync(f, 'utf8') }));
    const sheets: Record<string, StyleInfo> = Object.assign({}, ...all.map((f) => exportedSheets(f.rel, f.source, table)));
    const hits = all.filter((f) => f.rel.endsWith('.tsx')).flatMap((f) => scanSource(f.rel, f.source, table, sheets));
    const allowed = new Set(CONTRAST_ALLOWLIST.map((a) => a.key));
    const open = hits.filter((h) => !allowed.has(h.key)).map((h) => `${h.file}:${h.line} ${h.fg} on ${h.bg}: ${h.ratio} : 1 in ${h.mode} (needs ${h.min})`);
    expect(open, 'Text that is unreadable in one theme. Use an on-colour that matches the background (see theme.ts header).').toEqual([]);
    const seen = new Set(hits.map((h) => h.key));
    const stale = CONTRAST_ALLOWLIST.filter((a) => !a.pending && !seen.has(a.key)).map((a) => a.key);
    expect(stale, 'Allowlist entries that no longer match anything: remove them.').toEqual([]);
  });
});
