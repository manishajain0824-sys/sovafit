import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Look 7 M1: "Below the 1,200 kcal minimum" drew grey and regular because a later, more specific rule for the last plain hint won.
// jsdom has no CSS Modules cascade, so this walks plans.module.css: which rule wins for the element the drawer renders for that line
// (a <p class="hint intakeWarn"> that is the last child of .bmrBlock inside .goalDrawer)?
const css = readFileSync(join(__dirname, 'plans.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const ELEMENT_CLASSES = new Set(['hint', 'intakeWarn']);
const PARENT_CLASSES = new Set(['bmrBlock']);
const ANCESTOR_CLASSES = new Set(['goalDrawer']);

type Win = { value: string; spec: number; order: number };

function winnerFor(prop: string): string | null {
  const ruleRe = /([^{}@]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  let order = 0;
  let best: Win | null = null;
  while ((m = ruleRe.exec(css))) {
    order++;
    const decl = new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`).exec(m[2]!);
    if (!decl) continue;
    for (const raw of m[1]!.split(',')) {
      const sel = raw.trim();
      if (!sel || /[[#*]|::|:not|:has|:global|\bdata-/.test(sel)) continue;
      const parts = sel.split(/\s*>\s*|\s+/).filter(Boolean);
      const last = parts[parts.length - 1]!;
      const pseudos = last.match(/:[a-z-]+/g) ?? [];
      if (pseudos.some((p) => p !== ':last-child')) continue;
      const classOf = (t: string) => t.replace(/:[a-z-]+/g, '').split('.').filter(Boolean);
      const lastClasses = classOf(last);
      if (!lastClasses.length || !lastClasses.every((c) => ELEMENT_CLASSES.has(c))) continue;
      // Every earlier part must be satisfiable by the known parent / ancestor classes.
      const earlier = parts.slice(0, -1).flatMap(classOf);
      if (!earlier.every((c) => PARENT_CLASSES.has(c) || ANCESTOR_CLASSES.has(c))) continue;
      const spec = lastClasses.length + earlier.length + pseudos.length;
      if (!best || spec > best.spec || (spec === best.spec && order > best.order)) best = { value: decl[1]!.trim(), spec, order };
    }
  }
  return best ? best.value : null;
}

describe('look 7 M1: the last intake warning line is amber and bold', () => {
  it('the winning colour rule for the line is the warning colour', () => {
    expect(winnerFor('color')).toContain('--ct-warning');
  });
  it('the winning font-weight rule for the line is bold', () => {
    expect(winnerFor('font-weight')).toBe('700');
  });
});
