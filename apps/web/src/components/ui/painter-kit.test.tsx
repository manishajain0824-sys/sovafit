import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FilterChip, IconButton, IconTile, MountainHeader, MountainPage, PainterCard, PillAction, SectionLabel, Segment, type PainterCardVariant } from './painter-kit';

const css = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');

describe('painter kit (P3)', () => {
  it.each<PainterCardVariant>(['l1', 'hero', 'row', 'tile', 'nested'])('PainterCard %s gets its card class and has a rule', (v) => {
    expect(renderToStaticMarkup(<PainterCard variant={v}>x</PainterCard>)).toContain(`class="card-${v}"`);
    expect(css).toContain(`.card-${v}`);
  });

  it('l1 takes the accent line only when asked; the class passes through', () => {
    expect(renderToStaticMarkup(<PainterCard accent className="mine">x</PainterCard>)).toContain('data-accent=""');
    expect(renderToStaticMarkup(<PainterCard>x</PainterCard>)).not.toContain('data-accent');
    expect(renderToStaticMarkup(<PainterCard variant="hero" accent>x</PainterCard>)).not.toContain('data-accent');
    expect(renderToStaticMarkup(<PainterCard className="mine">x</PainterCard>)).toContain('class="card-l1 mine"');
  });

  it('nested is opaque (nest fill) and the hero keeps its glow', () => {
    expect(css).toMatch(/\.card-nested \{[^}]*background: var\(--ct-card-nest\)/);
    expect(css).toMatch(/\.card-hero \{[^}]*radial-gradient\(240px 100px at 0 0/);
  });

  it('section label is a heading with the lbl class', () => {
    expect(renderToStaticMarkup(<SectionLabel>This week</SectionLabel>)).toBe('<h2 class="lbl">This week</h2>');
  });

  it('pill is a button; chip is a span, or a toggle with aria-pressed', () => {
    expect(renderToStaticMarkup(<PillAction>Add</PillAction>)).toBe('<button type="button" class="pill-action">Add</button>');
    expect(renderToStaticMarkup(<FilterChip>Same</FilterChip>)).toBe('<span class="chip">Same</span>');
    expect(renderToStaticMarkup(<FilterChip selected onClick={() => {}}>Same</FilterChip>)).toContain('aria-pressed="true"');
    expect(renderToStaticMarkup(<FilterChip onClick={() => {}}>Same</FilterChip>)).toContain('aria-pressed="false"');
  });

  it('tap: the button is its own box around the capsule, so a finger (and the UI audit) gets 44 px', () => {
    expect(renderToStaticMarkup(<PillAction tap aria-label="Share Oats">Share</PillAction>)).toBe(
      '<button type="button" aria-label="Share Oats" class="tap-box"><span class="pill-action">Share</span></button>',
    );
    expect(renderToStaticMarkup(<FilterChip tap selected onClick={() => {}} data-testid="f">Soup</FilterChip>)).toBe(
      '<button type="button" data-testid="f" aria-pressed="true" class="tap-box"><span class="chip">Soup</span></button>',
    );
    expect(css).toMatch(/\(max-width: 899\.98px\), \(hover: none\) and \(pointer: coarse\) \{\s*\.tap-box \{ min-height: var\(--ct-tap-min\); min-width: var\(--ct-tap-min\); \}/);
    // The capsule still shows the selected tint and the focus ring, though the button around it carries both states.
    expect(css).toMatch(/\.tap-box\[aria-pressed='true'\] > \.chip \{/);
    expect(css).toMatch(/\.tap-box:focus-visible > \* \{[^}]*outline:/);
  });

  it('segment marks the selected tab', () => {
    const out = renderToStaticMarkup(<Segment options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} value="b" onChange={() => {}} aria-label="View" />);
    expect(out).toContain('role="tablist"');
    expect(out.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(out).toMatch(/aria-selected="true"[^>]*>B</);
  });

  it('icon tile is decorative; icon button needs its label', () => {
    expect(renderToStaticMarkup(<IconTile>i</IconTile>)).toContain('aria-hidden="true"');
    const b = renderToStaticMarkup(<IconButton aria-label="Close">x</IconButton>);
    expect(b).toContain('aria-label="Close"');
    expect(b).toContain('class="icon-button"');
  });

  it('focus ring is 2px / 2px from the tokens on every interactive kit control', () => {
    expect(css).toMatch(/\.pill-action:focus-visible[^{]*\.icon-button:focus-visible \{ outline: var\(--ct-focus-ring-width\) solid var\(--ct-text\); outline-offset: var\(--ct-focus-ring-offset\); \}/);
    expect(readFileSync(new URL('../../../../../packages/design-tokens/src/scale.ts', import.meta.url), 'utf8')).toMatch(/focusRing = \{ width: 2, offset: 2/);
  });

  it('mountain header is aria-hidden and its art exists in both themes', () => {
    const out = renderToStaticMarkup(<MountainHeader />);
    expect(out).toContain('aria-hidden="true"');
    expect(css).toContain("/art/mountain-light.webp");
    expect(css).toContain("/art/mountain-dark.webp");
    for (const t of ['light', 'dark']) expect(readFileSync(new URL(`../../../public/art/mountain-${t}.webp`, import.meta.url)).subarray(8, 12).toString()).toBe('WEBP');
  });

  it('kit rules use tokens only (no raw hex or rgba) in the painter block', () => {
    const block = css.slice(css.indexOf('Painter kit (P3'));
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgba?\(\s*\d+\s*,\s*\d+/);
  });

  it('MountainPage is a mountain host with the art first, then the page; the art is hidden below the desktop breakpoint (phone and tablet)', () => {
    const html = renderToStaticMarkup(<MountainPage><p>page</p></MountainPage>);
    expect(html).toBe('<div class="mt-host mt-page"><div aria-hidden="true" class="mt-art"><div class="mt-band"></div><div class="mt-band2"></div></div><p>page</p></div>');
    expect(css).toMatch(/@media \(max-width: 1199\.98px\) \{ \.mt-page \{ min-height: 0; \} \.mt-page > \.mt-art \{ display: none; \} \}/);
    expect(css).toMatch(/@media \(max-width: 1199\.98px\) \{ \.mt-page > \* \{ z-index: auto; \} \}/);
  });
});
