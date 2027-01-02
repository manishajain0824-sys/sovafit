import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import manifest from './manifest';
import { config } from '../proxy';

// "Add to Home Screen" on the coach site: without a manifest iOS opens the shortcut with browser bars.
const runsOn = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(new NextRequest(`https://x.test${path}`).nextUrl.pathname));

describe('web app manifest', () => {
  const m = manifest();

  it('opens standalone, with relative addresses so it works on whichever host served it', () => {
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.id).toBe('/');
    expect(m.name).toBe('Sovafit');
  });

  it('has 192 and 512 icons, each a PNG of the size it says', () => {
    expect(m.icons?.map((i) => i.sizes)).toEqual(['192x192', '512x512']);
    for (const icon of m.icons ?? []) {
      const png = readFileSync(fileURLToPath(new URL(`../../public${icon.src}`, import.meta.url)));
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
    }
  });

  it('is served without a session or a redirect, as are its icons', () => {
    expect(runsOn('/manifest.webmanifest')).toBe(false);
    for (const icon of m.icons ?? []) expect(runsOn(icon.src)).toBe(false);
    expect(runsOn('/manifest.webmanifest-x')).toBe(true);
  });
});
