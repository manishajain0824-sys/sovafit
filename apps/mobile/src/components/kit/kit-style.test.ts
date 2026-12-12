import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio, copper, edge, elevation, status, surface } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { badgeStyle, cardStyle, deltaPill, kitColors, onFeature, toneColors } from './kit-style';

describe('cardStyle', () => {
  it('standard card: its fill, a 1 px warm hairline, the soft shadow, radius 20', () => {
    for (const s of ['light', 'dark'] as const) {
      expect(cardStyle(s)).toEqual({
        backgroundColor: surface[s].card,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: edge[s].hairline,
        boxShadow: elevation[s].card,
      });
    }
  });
  it('feature card: charcoal, copper edge, deeper shadow', () => {
    expect(cardStyle('light', 'feature')).toMatchObject({ backgroundColor: surface.light.feature, borderColor: edge.light.copper, boxShadow: elevation.light.feature });
    expect(cardStyle('dark', 'feature')).toMatchObject({ backgroundColor: surface.dark.feature, borderColor: edge.dark.copper });
  });
  it('inset tile: radius 14, no shadow', () => {
    const c = cardStyle('dark', 'inset');
    expect(c.borderRadius).toBe(14);
    expect(c.boxShadow).toBeUndefined();
  });
  it('selected: copper 1.5 px edge and the tint; none: no edge', () => {
    expect(cardStyle('dark', 'card', 'selected')).toMatchObject({ borderWidth: 1.5, borderColor: edge.dark.selected, backgroundColor: surface.dark.selected });
    expect(cardStyle('light', 'card', 'none').borderWidth).toBeUndefined();
  });
  it('a selected feature card keeps its charcoal fill with the 1.5 px copper edge', () => {
    expect(cardStyle('light', 'feature', 'selected')).toMatchObject({ backgroundColor: surface.light.feature, borderWidth: 1.5, borderColor: edge.light.selected });
  });
  it('never a glow shadow in Dark', () => {
    for (const v of ['card', 'feature'] as const) expect(JSON.stringify(cardStyle('dark', v).boxShadow)).not.toMatch(/rgba\((?!0, 0, 0)/);
  });
});

describe('contrast of the kit text', () => {
  it('page text and secondary text read on every card fill, Light and Dark (>= 4.5 : 1)', () => {
    for (const s of ['light', 'dark'] as const) {
      const c = kitColors(s);
      for (const fill of [surface[s].page, surface[s].card, surface[s].inset]) {
        expect(contrastRatio(c.text, fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(c.text2, fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(c.copperText, fill), `${s} copper words on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('text on the feature card reads (>= 4.5 : 1), copper words included', () => {
    for (const s of ['light', 'dark'] as const) {
      const f = onFeature(s);
      for (const t of [f.text, f.text2, f.copperText]) expect(contrastRatio(t, surface[s].feature)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('Light copper words are the deep copper, never the mark copper', () => {
    expect(kitColors('light').copperText).not.toBe(copper);
  });
});

describe('deltaPill', () => {
  it('colours by good/bad for the metric, not by direction', () => {
    expect(deltaPill('up', '4%')).toMatchObject({ tone: 'up', text: '▲ 4%' });
    expect(deltaPill('down', '4%')).toMatchObject({ tone: 'down', text: '▼ 4%' });
    expect(deltaPill('down', '0.6 kg', true)).toMatchObject({ tone: 'up', text: '▼ 0.6 kg' });
    expect(deltaPill('up', '1 kg', false).tone).toBe('down');
  });
  it('same and first have no arrow and a plain label for screen readers', () => {
    expect(deltaPill('same', 'Same')).toEqual({ tone: 'same', text: 'Same', a11y: 'Same' });
    expect(deltaPill('first', 'First time').tone).toBe('first');
  });
  it('spells out direction and verdict for screen readers', () => {
    expect(deltaPill('down', '0.6 kg', true).a11y).toBe('Down 0.6 kg, better');
  });
  it('tone colours come from the status tokens', () => {
    expect(toneColors('light', 'down')).toEqual(status.light.down);
  });
});

describe('badgeStyle', () => {
  it('40 px, radius 12, copper tint; inline is a bare 20 px box', () => {
    expect(badgeStyle()).toMatchObject({ width: 40, height: 40, borderRadius: 12 });
    expect(badgeStyle(true)).toMatchObject({ width: 20, height: 20 });
    expect(badgeStyle(true).backgroundColor).toBeUndefined();
  });
});

describe('the kit is not wired in yet (no screen migration in this PR)', () => {
  const SRC = join(__dirname, '..', '..');
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
  it('only the kit itself and the gallery import it', () => {
    const users = walk(SRC).filter((f) => !f.includes(join('components', 'kit')) && /@\/components\/kit/.test(readFileSync(f, 'utf8')));
    expect(users.map((f) => f.slice(SRC.length + 1))).toEqual([join('app', '(app)', 'kit-gallery.tsx')]);
  });
  it('the gallery is dev only and nothing links to it', () => {
    const gallery = readFileSync(join(SRC, 'app', '(app)', 'kit-gallery.tsx'), 'utf8');
    expect(gallery).toMatch(/if \(!__DEV__\) return <Redirect/);
    const links = walk(SRC).filter((f) => !f.endsWith('kit-gallery.tsx') && !f.endsWith('kit-style.test.ts') && /kit-gallery/.test(readFileSync(f, 'utf8')));
    expect(links.map((f) => f.slice(SRC.length + 1))).toEqual([join('app', '(app)', '_layout.tsx')]);
  });
});
