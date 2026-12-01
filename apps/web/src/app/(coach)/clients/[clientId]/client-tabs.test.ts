import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../../../../next.config';
import { CLIENT_TABS } from './client-tabs';

// Every tab on a client's page links to /clients/<id><path>. Each path must be a page in the (tabs) route group, or
// the tab is a 404 (the Forms tab once pointed at /assessments/forms).
const TABS_DIR = join(__dirname, '(tabs)');

describe('CLIENT_TABS', () => {
  it.each(CLIENT_TABS.map((t) => [t.label, t] as const))('%s links to a page that exists', (_label, tab) => {
    expect(existsSync(join(TABS_DIR, tab.path, 'page.tsx')), `${TABS_DIR}${tab.path}/page.tsx`).toBe(true);
  });

  it('each tab is highlighted on its own page: the segment is the path’s only folder', () => {
    for (const t of CLIENT_TABS) expect(t.path).toBe(t.segment === null ? '' : `/${t.segment}`);
  });
});

describe('old client Forms tab address', () => {
  it('redirects permanently to the Forms tab', async () => {
    const rules = await nextConfig.redirects!();
    expect(rules).toContainEqual({ source: '/clients/:clientId/assessments/forms', destination: '/clients/:clientId/forms', permanent: true });
    expect(rules).toContainEqual({ source: '/clients/:clientId/assessments/forms/:path*', destination: '/clients/:clientId/forms/:path*', permanent: true });
  });
});
