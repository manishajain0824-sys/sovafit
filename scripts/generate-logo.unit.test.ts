import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { EMAIL_LOGO_HEIGHT, EMAIL_LOGO_PATH, EMAIL_LOGO_WIDTH } from '../packages/shared/src/email/brand';
import { COPPER, DEEP, OUTPUTS, SVG_OUTPUTS, icoFromPngs, pixelFaviconSvg, renderPng, shinyIconSvg } from './generate-logo';

const root = join(__dirname, '..');

describe('generate-logo', () => {
  it('draws the hand-pixelled favicons pixel for pixel (copper on the obsidian tile)', async () => {
    const png = await renderPng(pixelFaviconSvg(16), 16);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([16, 16]);
    // row 1, column 4 is the S's top bar ('#'); row 6, column 6 is the tile ('.')
    const at = (x: number, y: number) => '#' + [0, 1, 2].map((c) => data[(y * 16 + x) * info.channels + c]!.toString(16).padStart(2, '0')).join('').toUpperCase();
    expect(at(4, 1)).toBe(COPPER);
    expect(at(6, 6)).toBe('#171717');
  });

  it('writes a valid .ico with one PNG per size', () => {
    const a = Buffer.from('png-a');
    const b = Buffer.from('png-bb');
    const ico = icoFromPngs([{ size: 16, data: a }, { size: 32, data: b }]);
    expect(ico.readUInt16LE(2)).toBe(1); // type: icon
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico[6]).toBe(16);
    expect(ico[22]).toBe(32);
    expect(ico.readUInt32LE(6 + 12)).toBe(38);
    expect(ico.subarray(38, 43).toString()).toBe('png-a');
    expect(ico.subarray(43).toString()).toBe('png-bb');
  });

  it('the committed SVG outputs are up to date (re-run generate-logo.ts after changing the logo)', () => {
    for (const { path, svg } of SVG_OUTPUTS) expect(readFileSync(join(root, path), 'utf8'), path).toBe(svg());
  });

  it('the main app icon is the shiny owl, opaque, and has every size it needs', () => {
    expect(shinyIconSvg()).toContain('filter="url(#bevelL)"');
    const icon = OUTPUTS.find((o) => o.path.endsWith('/icon.png'));
    expect(icon).toMatchObject({ size: 1024, opaque: true });
    expect(OUTPUTS.map((o) => o.path)).toEqual(
      expect.arrayContaining([
        'apps/mobile/assets/images/icon-dark.png',
        'apps/mobile/assets/images/icon-tinted.png',
        'apps/mobile/assets/images/notification-icon.png',
        'apps/mobile/assets/images/splash-icon.png',
        'apps/web/src/app/apple-icon.png',
        'apps/web/src/app/icon1.png',
        'apps/admin/src/app/icon2.png',
      ]),
    );
  });

  it('the Dark icon is the shiny owl and opaque (the tinted one stays the flat white owl)', async () => {
    const dark = OUTPUTS.find((o) => o.path.endsWith('/icon-dark.png'));
    expect(dark).toMatchObject({ size: 1024, opaque: true });
    expect(dark?.svg()).toBe(shinyIconSvg());
    const tinted = OUTPUTS.find((o) => o.path.endsWith('/icon-tinted.png'));
    expect(tinted?.svg()).not.toBe(shinyIconSvg());
    expect(tinted?.opaque).toBeUndefined();
  });

  it('the email logo is the light lockup on white, a PNG at twice its display size, on the website', async () => {
    const out = OUTPUTS.find((o) => o.path === `apps/web/public${EMAIL_LOGO_PATH}`);
    expect(out).toMatchObject({ size: 2 * EMAIL_LOGO_WIDTH, height: 2 * EMAIL_LOGO_HEIGHT, background: '#FFFFFF' });
    const committed = readFileSync(join(root, out!.path));
    const { data, info } = await sharp(committed).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([2 * EMAIL_LOGO_WIDTH, 2 * EMAIL_LOGO_HEIGHT, 3]); // opaque
    const at = (x: number, y: number) => '#' + [0, 1, 2].map((c) => data[(y * info.width + x) * 3 + c]!.toString(16).padStart(2, '0')).join('').toUpperCase();
    expect(at(0, 0)).toBe('#FFFFFF');
    // The owl is drawn in the light theme's deep copper.
    const pixels = new Set<string>();
    for (let y = 0; y < info.height; y += 2) for (let x = 0; x < info.width / 4; x += 2) pixels.add(at(x, y));
    expect(pixels.has(DEEP)).toBe(true);
    // Re-rendering gives the committed image (re-run generate-logo.ts after changing the logo).
    const fresh = await renderPng(out!.svg(), out!.size, { height: out!.height, background: out!.background });
    expect((await sharp(fresh).raw().toBuffer()).equals(data)).toBe(true);
  });
});
