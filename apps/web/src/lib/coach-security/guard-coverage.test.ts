import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Coach sign-in security is enforced by requireCoach (lib/auth.ts). Hiding things in the UI is not enough: every coach
// page and every exported coach server action must call it, so a password-only session is stopped on the server.
// The proxy's quick check covers navigation too, but server actions skip the proxy redirect on purpose.

const SRC = join(__dirname, '..', '..');
const COACH = join(SRC, 'app', '(coach)');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// Pages that only redirect to another coach page (which checks) and show no data.
const REDIRECT_ONLY = ['corrective/page.tsx', 'clients/[clientId]/(tabs)/body/page.tsx'];

describe('requireCoach guards the whole coach site', () => {
  const files = walk(COACH);

  it('every coach page calls requireCoach (directly or through a page-data helper that does)', () => {
    const missing = files
      .filter((f) => f.endsWith('page.tsx'))
      .filter((f) => !REDIRECT_ONLY.includes(relative(COACH, f)))
      .filter((f) => !/requireCoach|from '@\/lib\/page-data'/.test(readFileSync(f, 'utf8')));
    expect(missing.map((f) => relative(COACH, f))).toEqual([]);
  });

  it('every exported coach server action calls requireCoach', () => {
    const missing: string[] = [];
    for (const f of files.filter((p) => /\.tsx?$/.test(p) && !p.includes('.test.'))) {
      const text = readFileSync(f, 'utf8');
      if (!/^'use server';/m.test(text)) continue;
      for (const part of text.split(/(?=^export (?:async )?function )/m).slice(1)) {
        const name = /^export (?:async )?function (\w+)/.exec(part)?.[1];
        if (name && !part.includes('requireCoach')) missing.push(`${relative(COACH, f)}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the service-role store is never imported by browser code', () => {
    const offenders = walk(SRC)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
      .filter((f) => {
        const text = readFileSync(f, 'utf8');
        return /^'use client';/m.test(text) && /coach-security\/store/.test(text);
      });
    expect(offenders.map((f) => relative(SRC, f))).toEqual([]);
  });
});
