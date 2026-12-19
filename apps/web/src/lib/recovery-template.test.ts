import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The recovery email is shared by coaches (website) and clients (app). The app asks for the universal link as redirectTo;
// every other request, the web's forgot-password form included, keeps the website link exactly as before.
const html = readFileSync(resolve(__dirname, '../../../../supabase/templates/recovery.html'), 'utf8');

describe('recovery email template', () => {
  it('keeps the website link for every request that is not the app\'s', () => {
    expect(html).toContain('{{ else }}{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/set-password{{ end }}');
  });
  it('uses the app link only when redirectTo is exactly the app\'s universal link', () => {
    expect(html).toContain('{{ if eq .RedirectTo "https://sovafit.app/app/reset" }}{{ .RedirectTo }}?token_hash={{ .TokenHash }}');
  });
  it('the app\'s redirect is on the Supabase allow-list', () => {
    const config = readFileSync(resolve(__dirname, '../../../../supabase/config.toml'), 'utf8');
    expect(config).toMatch(/additional_redirect_urls = \[[^\]]*"https:\/\/sovafit\.app\/app\/reset"/);
  });
});
