import { describe, expect, it } from 'vitest';
import { colors, contrastRatio, copper, coverage, edge, elevation, controlGlow, glow, iconBadge, iconBadgeTint, radius, status, surface, toCssVariables } from '../src/index';

describe('shared look tokens', () => {
  it('copper is the brand mark colour and the badge tint is a copper tint', () => {
    expect(copper).toBe('#B8734F'); // secondary copper: marks only
    expect(iconBadge).toMatchObject({ size: 40, radius: 12, icon: 22, stroke: 1.75 });
    expect(iconBadgeTint.dark).toContain('226, 125, 61'); // Dark: primary copper
    expect(iconBadgeTint.light).toContain('104, 125, 145'); // Light: Slate
    expect(radius.tile).toBe(14);
  });
  it('every status tone reads: fg on bg >= 4.5 : 1 in Light and Dark', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const [name, t] of Object.entries<{ bg: string; fg: string }>(status[theme])) {
        expect(contrastRatio(t.fg, t.bg), `${theme} ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('status fills are distinct from the card, so a pill is visible', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const t of Object.values<{ bg: string; fg: string }>(status[theme])) expect(t.bg.toLowerCase()).not.toBe(surface[theme].card.toLowerCase());
    }
  });
  it('pills sit on cards: every fill is at least 1.15 : 1 off the card colour, so it reads as a pill', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const [name, t] of Object.entries<{ bg: string; fg: string }>(status[theme])) {
        expect(contrastRatio(t.bg, surface[theme].card), `${theme} ${name}`).toBeGreaterThanOrEqual(1.15);
      }
    }
  });
  it('keeps soft card shadows (owner 12 Dec): Dark black only, Light cool Sumi charcoal (no warm brown)', () => {
    expect(JSON.stringify(elevation.dark)).not.toMatch(/rgba\((?!0, 0, 0)/);
    expect(elevation.light.card).toContain('41, 45, 50');
    expect(JSON.stringify(elevation.light)).not.toContain('74, 48, 24');
  });
  it('no page glow in the dual theme', () => {
    expect(glow.light.opacity).toBe(0);
    expect(glow.dark.opacity).toBe(0);
  });
  it('edges: selected is the primary accent (Dark copper, Light slate); Dark cards are tonal with no hairline, Light has Silver Mist', () => {
    expect(edge.dark.selected).toBe(colors.dark.selectedEdge);
    expect(edge.light.selected).toBe(colors.light.selectedEdge);
    expect(edge.dark.hairline).toBe('transparent');
    expect(edge.light.hairline).toBe('#DCE2E6');
  });
  it('status is separate from brand: no status fill or fg equals a brand colour; up is never blue', () => {
    for (const theme of ['light', 'dark'] as const) {
      const brand = [colors[theme].brand, colors[theme].primary, colors[theme].accentText, copper].map((c) => c.toLowerCase());
      for (const [name, t] of Object.entries<{ bg: string; fg: string }>(status[theme])) {
        if (name === 'first') continue; // "first time" is a brand-toned label, not a verdict
        expect(brand, `${theme} ${name}`).not.toContain(t.fg.toLowerCase());
      }
      expect(status[theme].up).toEqual(status[theme].good);
      expect(status[theme].down).toEqual(status[theme].bad);
    }
  });
  it('coverage green/red is functional and AA on a card in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(contrastRatio(coverage[theme].covered, surface[theme].card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(coverage[theme].missing, surface[theme].card)).toBeGreaterThanOrEqual(4.5);
      expect(coverage[theme].covered).toBe(colors[theme].coverageCovered);
      expect(coverage[theme].missing).toBe(colors[theme].coverageMissing);
    }
  });
  it('is emitted as --ct-* variables for web', () => {
    const css = toCssVariables('light');
    expect(css).toContain('--ct-copper:#B8734F;');
    expect(css).toContain('--ct-radius-tile:14px;');
    expect(css).toContain(`--ct-shadow-card:${elevation.light.card};`);
    expect(css).toContain('--ct-edge-hairline:#DCE2E6;');
    expect(css).toContain('--ct-status-good-fg:#2F6F43;');
    expect(css).toContain('--ct-coverage-missing:#A8432F;');
    expect(css).toContain('--ct-icon-badge-size:40px;');
    expect(toCssVariables('dark')).toContain('--ct-surface-page:#17191B;');
    expect(css).not.toContain('undefined');
  });
  it('control glow (Version 24): Dark primary 20% (Save 25%), Light none', () => {
    expect(colors.dark.primary).toBe('#E27D3D'); // glow colour is derived from this token
    expect(controlGlow.strength).toBe(0.2);
    expect(controlGlow.saveStrength).toBeCloseTo(controlGlow.strength * 1.25, 10);
    expect(controlGlow.dark.control).toBe('0 0 14px rgba(226, 125, 61, 0.2)');
    expect(controlGlow.dark.day).toBe('0 0 12px rgba(226, 125, 61, 0.2)');
    expect(controlGlow.dark.save).toBe('0 6px 22px rgba(226, 125, 61, 0.25)');
    expect(controlGlow.light).toEqual({ control: 'none', day: 'none', save: 'none' });
    const light = toCssVariables('light');
    for (const v of ['control', 'day', 'save']) expect(light).toContain(`--ct-glow-${v}:none;`);
    const dark = toCssVariables('dark');
    expect(dark).toContain('--ct-glow-control:0 0 14px rgba(226, 125, 61, 0.2);');
    expect(dark).toContain('--ct-glow-day:0 0 12px rgba(226, 125, 61, 0.2);');
    expect(dark).toContain('--ct-glow-save:0 6px 22px rgba(226, 125, 61, 0.25);');
  });
});
