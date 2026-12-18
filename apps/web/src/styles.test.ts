import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toCssVariables, toThemedCssVariables } from '@caltracker/design-tokens';

// Every colour must come from @caltracker/design-tokens via var(--ct-*), so a dark theme can be added later.
// Files still waiting for their phase 2 restyle. This list may only shrink (now empty: every web CSS file is restyled).
const PENDING_RESTYLE: string[] = [];
// The public site (sovafit.app, components/site/r7/r7.module.css) is in the Painter design since 19 Dec 2026: tokens only, Light and
// Dark, like every coach page, so it is checked for raw colours too (it is no longer an own-palette file).
// The signed-out pages (AuthShell) follow the coach's Appearance since painter G6 (P21), so they use tokens like every
// other coach page and are checked for raw colours too.
// The Coaching Plans presentation (app/(coach-shell)/plans/plans-stage.module.css) is always the owner-approved matte charcoal
// and copper design, whatever the coach's Appearance (it is the sales look, shown to clients), so it keeps one fixed palette
// scoped to its stage.
const OWN_PALETTE = [
  'app/(coach-shell)/plans/plans-stage.module.css',
];

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;
const srcDir = fileURLToPath(new URL('.', import.meta.url));
const cssFiles = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.css'))
  .map((f) => relative(srcDir, join(srcDir, f)).split('\\').join('/'))
  .sort();
// Only these literals are allowed, and only in the Weekly plan editor (N3): the owner's Training / Rest greens (Dark, Light) and their white text.
const ALLOWED_LITERALS: Record<string, RegExp> = {
  'app/(coach)/clients/[clientId]/nutrition-tab/week-plan.module.css': /#(?:2b7449|1d5236|276a41|133823|fff)\b/gi,
};
const hasRawColour = (file: string) => RAW_COLOUR.test(readFileSync(join(srcDir, file), 'utf8').replace(ALLOWED_LITERALS[file] ?? /$^/g, ''));

describe('web CSS uses design tokens only', () => {
  it('finds the CSS files', () => {
    expect(cssFiles).toContain('app/globals.css');
  });

  it.each(OWN_PALETTE)('%s exists (otherwise remove it from OWN_PALETTE)', (file) => {
    expect(cssFiles).toContain(file);
  });

  it.each(cssFiles.filter((f) => !PENDING_RESTYLE.includes(f) && !OWN_PALETTE.includes(f)))('%s has no raw colours', (file) => {
    expect(hasRawColour(file), `${file} has a raw colour; use var(--ct-*)`).toBe(false);
  });

  it.each(PENDING_RESTYLE)('%s still needs its restyle (otherwise remove it from PENDING_RESTYLE)', (file) => {
    expect(cssFiles, `${file} no longer exists; remove it from PENDING_RESTYLE`).toContain(file);
    expect(hasRawColour(file), `${file} has no raw colours left; remove it from PENDING_RESTYLE`).toBe(true);
  });
});

// An unclosed rule (a lost "}" after a merge) silently swallows every rule after it in that file.
describe('web CSS has balanced braces', () => {
  it.each(cssFiles)('%s', (file) => {
    const text = readFileSync(join(srcDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/'[^']*'|"[^"]*"/g, '');
    let depth = 0;
    for (const ch of text) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      expect(depth, `${file} closes a rule it never opened`).toBeGreaterThanOrEqual(0);
    }
    expect(depth, `${file} leaves a rule open`).toBe(0);
  });
});

// A var(--ct-*) that no token defines is silently ignored by the browser (e.g. a padding of --ct-space-5, which
// doesn't exist, became 0 and squashed a dialog). Every token a stylesheet uses must be defined.
describe('web CSS only uses tokens that exist', () => {
  const css = cssFiles.map((f) => [f, readFileSync(join(srcDir, f), 'utf8')] as const);
  const defined = new Set<string>([
    ...[...toCssVariables().matchAll(/(--ct-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!),
    ...css.flatMap(([, text]) => [...text.matchAll(/(--ct-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!)),
    // Font families are defined by next/font in the root layout (variable: '--ct-font-…').
    ...[...readFileSync(join(srcDir, 'app/layout.tsx'), 'utf8').matchAll(/variable:\s*'(--ct-[a-z0-9-]+)'/g)].map((m) => m[1]!),
  ]);

  it('defines some tokens (sanity check)', () => {
    expect(defined.has('--ct-primary')).toBe(true);
  });

  it.each(css.map(([f]) => f))('%s uses only defined tokens', (file) => {
    const text = css.find(([f]) => f === file)![1];
    const used = [...text.matchAll(/var\((--ct-[a-z0-9-]+)/g)].map((m) => m[1]!);
    const missing = [...new Set(used.filter((t) => !defined.has(t)))];
    expect(missing, `${file} uses undefined tokens`).toEqual([]);
  });
});

// The UI kit's plain one-class rules live in the `ct-ui` cascade layer, so a page's own class always overrides them,
// whatever order the production build loads the stylesheets in (a flipped order once showed the sidebar logo twice).
// See app/globals.css for the layer order.
describe('UI kit styles stay overridable', () => {
  const LAYER_ORDER = '@layer ct-base, ct-ui, ct-shared;';
  const layered = ['app/globals.css', ...cssFiles.filter((f) => f.startsWith('components/ui/'))];

  /** The text with every `@layer <name> { … }` block taken out. */
  const outsideLayer = (text: string, name: string) => {
    let out = '';
    let i = 0;
    const open = `@layer ${name} {`;
    for (let at = text.indexOf(open); at !== -1; at = text.indexOf(open, i)) {
      out += text.slice(i, at);
      let depth = 0;
      let j = at + open.length - 1;
      for (; j < text.length; j++) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}' && --depth === 0) break;
      }
      i = j + 1;
    }
    return out + text.slice(i);
  };

  it.each(layered)('%s declares the layer order', (file) => {
    expect(readFileSync(join(srcDir, file), 'utf8')).toContain(LAYER_ORDER);
  });

  it.each(layered.filter((f) => f !== 'app/globals.css'))('%s keeps no plain one-class rule outside @layer ct-ui', (file) => {
    const text = outsideLayer(readFileSync(join(srcDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), 'ct-ui');
    const selectors = [...text.matchAll(/([^{};]+)\{/g)].flatMap((m) => m[1]!.split(',').map((s) => s.trim()));
    expect(selectors.filter((s) => /^\.[\w-]+$/.test(s))).toEqual([]);
  });
});

// The coach mountain is sized to the screen, not to the page: on a tall page (Profile) a page-height size stretched it flat.
describe('coach mountain art', () => {
  const css = readFileSync(join(srcDir, 'app/globals.css'), 'utf8');
  const band = /\.mt-band \{([^}]*?)\n?\s*-webkit-mask/s.exec(css)?.[1] ?? '';
  it('sizes the image by viewport height, never by the page height', () => {
    expect(band).toMatch(/\/ auto \d+(\.\d+)?vh no-repeat/);
    expect(band).not.toMatch(/auto \d+%/);
  });
  it('keeps the art inside the first screen of the page', () => {
    expect(css).toMatch(/\.mt-host > \.mt-art \{[^}]*height: \d+(\.\d+)?(vh|dvh)/);
  });
  it('fades the whole art box out to fully transparent, in many eased steps, so it never ends in a hard edge', () => {
    const rule = /\.mt-host > \.mt-art \{[^}]*\}/.exec(css)?.[0] ?? '';
    const mask = /(?<!-webkit-)mask-image: (linear-gradient\([^;]*\));/.exec(rule)?.[1] ?? '';
    expect(mask).toMatch(/^linear-gradient\(180deg/);
    expect(rule).toMatch(/-webkit-mask-image: linear-gradient\(180deg/);
    const stops = [...mask.matchAll(/(?:color-mix\(in srgb, var\(--ct-bg\) ([\d.]+)%, transparent\)|var\(--ct-bg\)|transparent) ([\d.]+)%/g)].map((m) => ({ a: m[1] ? Number(m[1]) / 100 : m[0].startsWith('var') ? 1 : 0, at: Number(m[2]) }));
    expect(stops.length).toBeGreaterThanOrEqual(8);
    expect(stops.at(-1)).toEqual({ a: 0, at: 100 });
    // fully opaque until the fade starts, fade covers at least the last 35% of the box
    expect(stops[0]!.a).toBe(1);
    expect(stops.find((s) => s.a < 1)!.at - 4).toBeLessThanOrEqual(65);
    // monotone, and no single step drops more than 0.2 (that is what shows as a band)
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i]!.a).toBeLessThanOrEqual(stops[i - 1]!.a);
      expect(stops[i - 1]!.a - stops[i]!.a).toBeLessThanOrEqual(0.2);
    }
  });
});

// The public marketing pages (Painter, 19 Dec 2026): Light and Dark both come from tokens, and the boot script keeps <html data-theme> in step.
describe('public site is themed by tokens', () => {
  const site = readFileSync(join(srcDir, 'components/site/r7/r7.module.css'), 'utf8');
  it('has no raw colours, even in its short palette names', () => {
    expect(RAW_COLOUR.test(site)).toBe(false);
  });
  it('points its palette at --ct tokens', () => {
    for (const name of ['--bg', '--card', '--ink', '--muted', '--btn', '--btn-ink', '--line']) expect(site).toMatch(new RegExp(`${name}:var\\(--ct-`));
  });
  it('keeps text at 12 px or more', () => {
    const sizes = [...site.matchAll(/font(?:-size)?:\s*(?:\d+\s+)?(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
  it('marks its root so a visitor with no JS and no choice on a light device gets light tokens (fallback in css.ts, tokens only)', () => {
    const shell = readFileSync(join(srcDir, 'components/site/r7/shell.tsx'), 'utf8');
    expect(shell).toContain('data-follow-device');
    expect(toThemedCssVariables()).toContain(':root[data-theme="dark"]:has([data-follow-device]):not([data-sf-theme])');
  });
  it('pins data-theme with the visitor choice, or follows the device', () => {
    const toggle = readFileSync(join(srcDir, 'components/site/r7/theme-toggle.tsx'), 'utf8');
    expect(toggle).toContain("setAttribute('data-theme','system')");
    expect(toggle).toContain("document.documentElement.setAttribute('data-theme', next)");
  });
});
