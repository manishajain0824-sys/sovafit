import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EMAIL_LAYOUT_END,
  EMAIL_LAYOUT_START,
  EMAIL_HEADER_LOGO_HEIGHT,
  EMAIL_HEADER_LOGO_URL,
  EMAIL_HEADER_LOGO_WIDTH,
  EMAIL_SITE_URL,
  emailLayout,
} from '../../src/index';

const TEMPLATES = fileURLToPath(new URL('../../../../supabase/templates/', import.meta.url));
const CONFIG = fileURLToPath(new URL('../../../../supabase/config.toml', import.meta.url));

const LOGO_IMG = `<img src="${EMAIL_HEADER_LOGO_URL}" width="${EMAIL_HEADER_LOGO_WIDTH}" height="${EMAIL_HEADER_LOGO_HEIGHT}" alt="Sovafit"`;

describe('email layout', () => {
  it('starts with the owl logo as an absolute https PNG with its size and alt text', () => {
    expect(EMAIL_SITE_URL).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    expect(EMAIL_HEADER_LOGO_URL).toBe(`${EMAIL_SITE_URL}/email/sovafit-email-logo.png`);
    // Only characters a URL never escapes: the live site answered '/email/…@2x.png' with a 307 to '%40', and a mail
    // client must get the image straight away.
    expect(new URL(EMAIL_HEADER_LOGO_URL).pathname).toMatch(/^[A-Za-z0-9/._-]+$/);
    expect(emailLayout('<p>Hi</p>')).toContain(LOGO_IMG);
  });

  it('puts the content between the layout start and end, on a white background, with no pink', () => {
    const html = emailLayout('<p>Hi</p>');
    expect(html).toBe(`${EMAIL_LAYOUT_START}<p>Hi</p>${EMAIL_LAYOUT_END}`);
    expect(html.indexOf(LOGO_IMG)).toBeLessThan(html.indexOf('<p>Hi</p>'));
    expect(html).toContain('bgcolor="#FFFFFF"');
    expect(html).not.toMatch(/#(E6007E|FF69B4|FFC0CB|FF1493|DB2777|EC4899)/i);
    // Every table opened is closed.
    expect(html.match(/<table/g)?.length).toBe(html.match(/<\/table>/g)?.length);
  });
});

describe('Supabase Auth email templates (supabase/templates)', () => {
  const files = readdirSync(TEMPLATES).filter((f) => f.endsWith('.html'));

  it('every template configured in config.toml is in the folder', () => {
    const paths = [...readFileSync(CONFIG, 'utf8').matchAll(/^content_path = "\.\/supabase\/templates\/([^"]+)"/gm)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(files, p).toContain(p);
  });

  it.each(files)('%s starts with the Sovafit logo layout and closes it (copy of packages/shared/src/email/brand.ts)', (file) => {
    const html = readFileSync(TEMPLATES + file, 'utf8');
    expect(html).toContain(LOGO_IMG);
    expect(html.startsWith(EMAIL_LAYOUT_START), `${file}: update its header to EMAIL_LAYOUT_START`).toBe(true);
    expect(html.endsWith(EMAIL_LAYOUT_END), `${file}: update its footer to EMAIL_LAYOUT_END`).toBe(true);
  });
});
