import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Look 7 MUST 11: on the iPad drawer the four tabs must be as wide as their words and spread
// with space-between. The earlier fix only set padding, but the base rule gives every tab
// `flex: 1 1 0` (equal widths), so padding changed nothing. The override must come LATER.
const css = readFileSync(join(__dirname, 'plans.module.css'), 'utf8');

describe('add drawer tabs (iPad)', () => {
  const base = css.indexOf('.addDrawer .sources > button { flex: 1 1 0;');
  const m = /@media \(min-width: 600px\) and \(min-height: 500px\) \{ \.addDrawer \.sources \{([^}]*)\} \.addDrawer \.sources > button \{([^}]*)\}/.exec(css);

  it('has the equal-width base rule (so the override matters)', () => {
    expect(base).toBeGreaterThan(-1);
  });
  it('the tray spreads the tabs with space-between and no fixed gap', () => {
    expect(m?.[1]).toMatch(/justify-content:\s*space-between/);
    expect(m?.[1]).toMatch(/gap:\s*0/);
  });
  it('each tab is as wide as its word: flex none, 10px side padding, 44px tap box kept', () => {
    expect(m?.[2]).toMatch(/flex:\s*none/);
    expect(m?.[2]).toMatch(/padding-inline:\s*10px/);
    expect(css).toMatch(/\.page \.sources > button \{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.addDrawer \.sources > button \{ min-height: 44px; border-block: 6px solid transparent/);
  });
  it('the override comes after the equal-width rule so it wins', () => {
    expect(m && css.indexOf(m[0])).toBeGreaterThan(base);
  });
});
