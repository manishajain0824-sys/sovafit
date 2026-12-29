import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The "Runs for" box printed its end date over "4 weeks" at iPad widths. The date sits inside the box only where the box
// is wide enough; otherwise it has its own line under it. jsdom has no layout, so these read the CSS and the card.
const css = readFileSync(join(__dirname, 'plans.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const card = readFileSync(join(__dirname, 'plan-settings-card.tsx'), 'utf8');
const bodies = (selector: string) => [...css.matchAll(new RegExp(`(?<![\\w-])\\${selector}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1] ?? '');

describe('the end date of "Runs for"', () => {
  it('has a box of its own to measure', () => {
    expect(card).toMatch(/<span className=\{styles\.runsToRoom\}>\s*<span [^>]*data-testid="plan-runs-to">/);
    expect(bodies('.runsToRoom').join(' ')).toContain('container-type: inline-size');
  });
  it('is on its own line unless that box is wide enough, and only then inside the field', () => {
    const inside = /@container \(min-width: ([\d.]+)rem\) \{\s*\.runsToIpad \{[^}]*position: absolute/.exec(css);
    expect(Number(inside?.[1])).toBeGreaterThanOrEqual(14);
    expect(bodies('.runsToIpad').filter((b) => b.includes('position: absolute'))).toHaveLength(1);
  });
  it('is not drawn on a phone, where the line under the fields says it', () => {
    expect(css).toMatch(/@container \(max-width: 599\.98px\) \{\s*\.runsFull, \.runsToRoom, \.statusIpad \{ display: none; \}/);
  });
});
