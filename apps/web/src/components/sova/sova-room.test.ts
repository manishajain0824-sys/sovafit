import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The floating owl must never end up on top of a page's last row, a toast or a save/send button. Everything is gated on
// html[data-sova] (set by the launcher only while Sova is on), so with Sova off nothing changes.

const src = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(src, p), 'utf8');
const GATE = ':global(html[data-sova])';

describe('room for the Sova button', () => {
  const globals = read('app/globals.css');

  it('is declared only while Sova is on', () => {
    expect(globals).toMatch(/html\[data-sova\] \{ --sova-clear: 96px; --sova-gutter: 64px; \}/);
    expect(globals).toMatch(/max-width: 599\.98px\) \{\s*html\[data-sova\] \{ --sova-clear: calc\(148px \+ env\(safe-area-inset-bottom\)\); \}/);
  });

  it('every page keeps that room under its last thing, but a page that fills the window does not scroll', () => {
    expect(globals).toContain('html[data-sova] main#main-content:not(:has([data-fills-window])) { padding-bottom: var(--sova-clear); }');
    expect(globals).toContain("html[data-sova] main#main-content:not(:has([data-fills-window][data-screen='thread'])) { padding-bottom: var(--sova-clear); }");
  });

  it('toasts sit above the button', () => {
    for (const file of ['components/row-toast.module.css', 'components/forms/forms.module.css', 'components/calendar/calendar.module.css', 'app/(coach)/programs/programs.module.css']) {
      const css = read(file);
      const toasts = [...css.matchAll(/\.(?:region|toastRegion|undoRegion)\s*\{[^}]*?bottom:\s*([^;]+);/g)].map((m) => m[1]!);
      expect(toasts.length, file).toBeGreaterThan(0);
      for (const bottom of toasts) expect(bottom, file).toMatch(/^max\(.*var\(--sova-clear, 0px\)\)$/);
    }
  });

  it('send and save controls stay left of the button', () => {
    for (const [file, cls] of [
      ['app/(coach)/messages/messages.module.css', '.composer'],
      ['app/(coach)/messages/messages.module.css', '.readOnlyNote'],
      ['app/(coach)/planner/planner.module.css', '.saveBar'],
      ['app/(coach)/assessments/forms/filled/[id]/fill.module.css', '.bar'],
      ['app/(coach)/nutrition/plans/plans.module.css', '.panelToast'],
      ['components/ui/layout.module.css', '.actionBar'],
    ] as const) {
      expect(read(file), `${file} ${cls}`).toContain(`${GATE} ${cls} { padding-right: var(--sova-gutter); }`);
    }
  });

  it('a phone chat, edge to edge, keeps the extra page gutter too', () => {
    expect(read('app/(coach)/messages/messages.module.css')).toContain(`${GATE} .composer, ${GATE} .readOnlyNote { padding-right: calc(var(--sova-gutter) + var(--ct-space-4)); }`);
  });

  it('in a phone chat the button drops into the composer row; menus and sheets cover it', () => {
    const css = read('components/sova/sova.module.css');
    expect(css).toMatch(/:global\(html\):has\(\[data-fills-window\]\[data-screen='thread'\]\) \.launcher \{ bottom: calc\(env\(safe-area-inset-bottom\) \+ 24px\); \}/);
    expect(css).toMatch(/\.launcher \{[^}]*z-index: 35;/);
  });
});
