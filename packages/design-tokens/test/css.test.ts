import { describe, expect, it } from 'vitest';
import { toCssVariables, toThemedCssVariables } from '../src/index';

describe('toCssVariables', () => {
  const css = toCssVariables();
  it('is a :root rule, then the phone-width overrides', () => {
    expect(css.startsWith(':root{')).toBe(true);
    expect(css.endsWith('}')).toBe(true);
  });
  it('emits colour, radius, size and shadow variables', () => {
    expect(css).toContain('--ct-bg:#F0F0ED;');
    expect(css).toContain('--ct-primary:#4E6275;');
    expect(css).toContain('--ct-ink-muted:#41464B;');
    expect(css).not.toContain('--ct-lime');
    expect(css).toContain('--ct-radius-card:20px;');
    expect(css).toContain('--ct-space-2-5:10px;');
    expect(css).toContain('--ct-size-screen-title:30px;');
    expect(css).toContain('--ct-shadow-sticker:0 2px 6px rgba(0,0,0,.2);');
  });
  it('contains no undefined', () => {
    expect(css).not.toContain('undefined');
  });
});

describe('toCssVariables shape tokens', () => {
  const css = toCssVariables();
  it('emits button base, press depth, border widths and sizing', () => {
    expect(css).toContain('--ct-base:4px;');
    expect(css).toContain('--ct-press:2px;');
    expect(css).toContain('--ct-border-width-card:0px;');
    expect(css).toContain('--ct-border-width-secondary-button:1.5px;');
    expect(css).toContain('--ct-button-min-height:48px;');
    expect(css).toContain('--ct-tap-min:44px;');
    expect(css).toContain('--ct-button-compact-height:44px;');
  });
  it('emits the UI-rules additions: strong border, 32/40/48 spacing and the focus ring', () => {
    expect(css).toContain('--ct-border-strong:#7E8A96;');
    expect(css).toContain('--ct-space-8:32px;');
    expect(css).toContain('--ct-space-10:40px;');
    expect(css).toContain('--ct-space-12:48px;');
    expect(css).toContain('--ct-focus-ring-width:2px;');
    expect(css).toContain('--ct-focus-ring-offset:2px;');
    expect(css).toContain('--ct-focus-ring-gap:0 0 0 2px var(--ct-bg);');
  });
  it('emits type weights and tracking, and no hand rotation', () => {
    expect(css).toContain('--ct-weight-body:500;');
    expect(css).toContain('--ct-weight-button:800;');
    expect(css).toContain('--ct-tracking-screen-title:-0.01em;');
    expect(css).toContain('--ct-tracking-button:0.03em;');
    expect(css).not.toContain('--ct-rotate-hand');
  });
});

describe('toCssVariables on phone-width screens', () => {
  const css = toCssVariables();
  const [base, phone] = css.split('@media');
  it('keeps the web caption size for iPads and desktops', () => {
    expect(base).toContain('--ct-size-caption:12px;');
  });
  it('makes titles 28 px and captions 13 px below the 600 px breakpoint, and changes nothing else there', () => {
    expect(phone).toBe(' (max-width: 599.98px){:root{--ct-size-screen-title:28px;--ct-size-caption:13px;}}');
  });
});

describe('toThemedCssVariables', () => {
  const css = toThemedCssVariables();
  it('starts with the light base and adds dark for data-theme="dark" and for "system" on a dark computer', () => {
    expect(css.startsWith(toCssVariables('light'))).toBe(true);
    expect(css).toContain(':root[data-theme="dark"]{--ct-bg:#17191B;');
    expect(css).toContain('@media (prefers-color-scheme: dark){:root[data-theme="system"]{--ct-bg:#17191B;');
    expect(css).toContain('--ct-primary:#E27D3D;');
    expect(css).toContain('--ct-on-primary:#17191B;');
  });
  it('swaps the status colours with the palette, so dark pills are muted tints', () => {
    expect(css).toContain(':root[data-theme="dark"]{');
    const dark = css.slice(css.indexOf(':root[data-theme="dark"]{'));
    expect(dark).toContain('--ct-status-down-bg:#3E2C2E;--ct-status-down-fg:#F0A397;');
    expect(css.startsWith(toCssVariables('light'))).toBe(true);
    expect(toCssVariables('light')).toContain('--ct-status-down-bg:#F4DFDA;');
  });
  it('gives titles the serif and body the sans', () => {
    expect(css).toContain('--ct-family-screen-title:var(--ct-font-serif),Georgia,serif;');
    expect(css).toContain('--ct-family-body:var(--ct-font-sans),system-ui,sans-serif;');
  });
});

describe('painter kit variables (P3)', () => {
  it('light and dark each carry the card levels and the action pill', () => {
    const light = toCssVariables('light');
    expect(light).toContain('--ct-card-edge:#CED5DB;');
    expect(light).toContain('--ct-card-nest:#F3F5F7;');
    expect(light).toContain('--ct-pill-action-bg:#4E6275;');
    const themed = toThemedCssVariables();
    expect(themed).toContain('--ct-card-edge:#38393A;');
    expect(themed).toContain('--ct-hero-border:rgba(226, 125, 61, 0.5);');
    expect(themed).not.toContain('undefined');
  });
  it('swaps the look variables (accent line, shadows, edges, glow, surfaces) with the theme', () => {
    const css = toThemedCssVariables();
    const start = css.indexOf(':root[data-theme="dark"]{');
    const darkBlock = css.slice(start, css.indexOf('}', start));
    const systemBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark){'));
    for (const block of [darkBlock, systemBlock]) {
      expect(block).toContain('--ct-accent-small-line:#E27D3D;');
      for (const name of ['accent-small-from', 'accent-large-border', 'shadow-sm', 'shadow-md', 'shadow-lg', 'shadow-edge', 'shadow-card', 'shadow-feature', 'edge-hairline', 'glow-color', 'icon-badge-tint', 'coverage-covered']) {
        expect(block).toContain(`--ct-${name}:`);
      }
    }
    expect(toCssVariables('light')).toContain('--ct-accent-small-line:#4E6275;');
  });
  it('gives the public site (data-follow-device) the light tokens on a light device when no Light/Dark choice is pinned', () => {
    const css = toThemedCssVariables();
    const sel = '@media (prefers-color-scheme: light){:root[data-theme="dark"]:has([data-follow-device]):not([data-sf-theme]){';
    expect(css).toContain(sel);
    const block = css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
    expect(block).toContain('--ct-bg:#');
    expect(block).toContain('color-scheme:light;');
    expect(block).not.toContain('--ct-bg:#17191B');
    // After the dark rule so it wins; the coach app (no marker) is untouched.
    expect(css.indexOf(sel)).toBeGreaterThan(css.indexOf(':root[data-theme="dark"]{'));
  });
});
