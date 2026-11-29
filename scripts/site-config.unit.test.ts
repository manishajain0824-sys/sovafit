import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGACY_SITE_HOSTS, SITE_HOST, SITE_URL } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';

// SITE_URL (packages/shared/src/site/site.ts) is the one place the coach site's address is written down. These files
// can't import it, so this test keeps them in step with it (docs/runbooks/apex-cutover.md).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

/** wrangler.jsonc allows // comments; strip whole-line and trailing ones (no "//" inside our strings but URLs). */
function jsonc(text: string): unknown {
  return JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));
}

describe('coach site address in config files', () => {
  it('the web Worker serves the site host and keeps every old address (which proxy.ts redirects)', () => {
    const wrangler = jsonc(read('apps/web/wrangler.jsonc')) as { routes: { pattern: string; custom_domain?: boolean }[] };
    const domains = wrangler.routes.filter((r) => r.custom_domain).map((r) => r.pattern);
    expect(domains).toContain(SITE_HOST);
    for (const host of LEGACY_SITE_HOSTS) expect(domains).toContain(host);
  });

  it('the deploy workflow uses SITE_URL for the Edge Functions and the smoke tests', () => {
    const workflow = read('.github/workflows/deploy-staging.yml');
    expect(workflow).toMatch(new RegExp(`^  SITE_URL: ${SITE_URL.replace(/\./g, '\\.')}$`, 'm'));
    expect(workflow).toContain('"PUBLIC_SITE_URL=$SITE_URL"');
    expect(workflow).toContain('STAGING_URL: ${{ env.SITE_URL }}');
    // No other hard-coded coach site address.
    for (const host of LEGACY_SITE_HOSTS) expect(workflow).not.toContain(`https://${host}`);
    expect(workflow.match(/PUBLIC_SITE_URL: (.*)/g) ?? []).toEqual(['PUBLIC_SITE_URL: ${{ env.SITE_URL }}']);
  });

  it('no app source still points at an old address', () => {
    for (const file of [
      'apps/mobile/src/lib/coach-account-logic.ts',
      'apps/web/playwright.staging.config.ts',
      'packages/shared/src/support/support-mailto.ts',
    ]) {
      for (const host of LEGACY_SITE_HOSTS) expect(read(file), file).not.toContain(host);
    }
  });
});
