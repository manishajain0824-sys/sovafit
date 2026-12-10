import { describe, expect, it } from 'vitest';
import { contrastRatio, copper, edge, elevation, glow, iconBadge, radius, status, surface, toCssVariables } from '../src/index';

describe('shared look tokens', () => {
  it('copper is the brand mark colour and the badge tint is a copper tint', () => {
    expect(copper).toBe('#B8734F');
    expect(iconBadge).toMatchObject({ size: 40, radius: 12, icon: 22, stroke: 1.75 });
    expect(iconBadge.tint).toContain('184, 115, 79');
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
  it('Dark shadows are black only (no glow); Light shadows are warm brown or charcoal', () => {
    expect(JSON.stringify(elevation.dark)).not.toMatch(/rgba\((?!0, 0, 0)/);
    expect(elevation.light.card).toContain('74, 48, 24');
  });
  it('one glow per theme, top-right copper family', () => {
    expect(glow.light.opacity).toBeGreaterThan(glow.dark.opacity);
    expect(glow.dark.color).toBe(copper);
  });
  it('edges: selected is the copper mark in both themes', () => {
    expect(edge.light.selected).toBe(copper);
    expect(edge.dark.selected).toBe(copper);
  });
  it('is emitted as --ct-* variables for web', () => {
    const css = toCssVariables('light');
    expect(css).toContain('--ct-copper:#B8734F;');
    expect(css).toContain('--ct-radius-tile:14px;');
    expect(css).toContain(`--ct-shadow-card:${elevation.light.card};`);
    expect(css).toContain('--ct-edge-hairline:rgba(184, 115, 79, 0.24);');
    expect(css).toContain('--ct-icon-badge-size:40px;');
    expect(toCssVariables('dark')).toContain('--ct-surface-page:#121211;');
    expect(css).not.toContain('undefined');
  });
});
