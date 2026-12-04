import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The coach layouts set viewport-fit=cover (lib/theme.ts COACH_VIEWPORT), so a home-screen web app on iPad / iPhone draws
// under the status bar and reports it as env(safe-area-inset-top). The coach frame must pad by it, or the sidebar's logo
// and the page header sit under the clock (Luis, iPad, 2026-12-04). e2e/safe-area.spec.ts checks the drawn result.
const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every declaration block for a selector (the selector list exactly as written), across media queries. */
function blocks(css: string, selector: string): string[] {
  const out: string[] = [];
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const m of css.matchAll(new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`, 'g'))) out.push(m[1]!);
  return out;
}

const coach = read('./coach.module.css');
const skeleton = read('../(coach-shell)/shell.module.css');

describe('coach frame keeps clear of the safe areas', () => {
  it('the sidebar (desktop and the iPad rail) starts below the status bar and past a left notch', () => {
    const sidebar = blocks(coach, '.sidebar').join('\n');
    expect(sidebar).toMatch(/padding:\s*calc\(var\(--coach-sidebar-top\) \+ env\(safe-area-inset-top\)/);
    expect(sidebar).toContain('env(safe-area-inset-left)');
    expect(sidebar).toContain('env(safe-area-inset-bottom)');
  });

  it('the sidebar column grows by the left inset', () => {
    const shell = blocks(coach, '.shell').join('\n');
    expect(shell).toContain('calc(232px + env(safe-area-inset-left))');
    expect(shell).toContain('calc(76px + env(safe-area-inset-left))');
  });

  it('the page starts below the status bar and clear of the right (and, on a phone, left) inset', () => {
    const content = blocks(coach, '.content').join('\n');
    expect(content).toContain('calc(var(--coach-content-top) + env(safe-area-inset-top))');
    expect(content).toContain('env(safe-area-inset-right)');
    expect(content).toContain('calc(var(--coach-content-x) + env(safe-area-inset-left))');
  });

  it('the phone tab bar keeps clear of the home indicator and the notch', () => {
    const bar = blocks(coach, '.tabBar').join('\n');
    for (const side of ['bottom', 'left', 'right']) expect(bar).toContain(`env(safe-area-inset-${side})`);
  });

  it('the loading frame matches', () => {
    const aside = blocks(skeleton, '.aside').join('\n');
    expect(aside).toContain('env(safe-area-inset-top)');
    expect(aside).toContain('env(safe-area-inset-left)');
  });
});
