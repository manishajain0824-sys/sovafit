// Closing a guarded screen group must open a named screen. With expo-router 58.1 a signed-in group that names nothing
// left an empty screen after "Sign out" until the app was reopened, and a link (a string) shows an empty screen while
// the redirect runs. The Maestro flow smoke/sign-out.yaml checks the same on a phone.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = join(__dirname, '../app');
const layouts = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('_layout.tsx'));

type Guard = { layout: string; guard: string; target: string | null; screens: string[] };
const guards: Guard[] = layouts.flatMap((layout) => {
  const source = readFileSync(join(APP, layout), 'utf8');
  return [...source.matchAll(/<\w+\.Protected guard=\{(.*?)\}(.*?)>\n([\s\S]*?)<\/\w+\.Protected>/g)].map((m) => ({
    layout,
    guard: m[1] ?? '',
    target: /redirectTo=\{\{ name: '([^']+)'/.exec(m[2] ?? '')?.[1] ?? null,
    screens: [...(m[3] ?? '').matchAll(/\.Screen name="([^"]+)"/g)].map((s) => s[1] ?? ''),
  }));
});
const targetOf = (layout: string, guard: string) => guards.find((g) => g.layout === layout && g.guard === guard)?.target;

describe('where a closed screen group sends people', () => {
  it('finds every guard in the app', () => {
    const written = layouts.reduce((n, f) => n + (readFileSync(join(APP, f), 'utf8').match(/\.Protected guard=/g)?.length ?? 0), 0);
    expect(guards).toHaveLength(written);
    expect(written).toBe(4);
  });

  it('opens sign-in after signing out', () => {
    expect(targetOf('_layout.tsx', 'signedIn')).toBe('(auth)');
  });

  it('opens "Ask your coach" after a removal and Today after joining', () => {
    expect(targetOf('(app)/_layout.tsx', 'hasCoach')).toBe('home');
    expect(targetOf('(app)/_layout.tsx', '!hasCoach')).toBe('(tabs)');
  });

  it('names a screen of the same layout that the guard does not close, never a link', () => {
    for (const { layout, target, screens } of guards) {
      if (target === null) continue;
      const base = join(APP, layout, '..', target);
      expect(existsSync(base) || existsSync(`${base}.tsx`), `${layout}: ${target}`).toBe(true);
      expect(screens).not.toContain(target);
    }
    for (const f of layouts) expect(readFileSync(join(APP, f), 'utf8'), f).not.toMatch(/redirectTo=(?!\{\{ name: )/);
  });
});
