import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Painter web gaps: the crash screen, the workout builder cards and the calculators take colours, edges and shadows
// from the themed tokens only (never a hex), in Light and Dark.
const src = join(__dirname, '..');
const read = (f: string) => readFileSync(join(src, f), 'utf8');
const NO_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;

describe('global-error crash screen', () => {
  const tsx = read('app/global-error.tsx');
  it('has no hand-written colour and takes the themed tokens', () => {
    expect(tsx).not.toMatch(NO_COLOUR);
    expect(tsx).toContain('toThemedCssVariables');
    expect(tsx).toContain('var(--ct-bg)');
    expect(tsx).toContain('var(--ct-text)');
  });
  it('follows the computer Light/Dark setting and keeps a 44px Try again button', () => {
    expect(tsx).toContain('data-theme="system"');
    expect(tsx).toContain("minHeight: 'var(--ct-tap-min)'");
  });
});

describe('workout builder cards', () => {
  const css = read('components/workout-builder/builder.module.css');
  it('has no hex or rgb colours', () => expect(css).not.toMatch(NO_COLOUR));
  it('a block is an L1 card (edge hairline, md shadow) and a set row a nested row', () => {
    expect(css).toMatch(/\.block \{[^}]*border: 1px solid var\(--ct-card-edge\)[^}]*box-shadow: var\(--ct-shadow-md\), inset 0 1px 0 var\(--ct-card-highlight\)/s);
    expect(css).toMatch(/\.setRow \{[^}]*border: 1px solid var\(--ct-card-nest-bd\)[^}]*background: var\(--ct-card-nest\)[^}]*box-shadow: var\(--ct-shadow-sm\)/s);
  });
});
