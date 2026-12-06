import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../../../../next.config';
import { clientShellRoute } from '@/lib/client-shell-paths';
import { CLIENT_TABS } from './client-tabs';

// Every tab on a client's page links to /clients/<id><path>. Each must be a client page address (the prebuilt shell,
// app/(coach-shell)/client-shell, shows it), or the tab is a 404 (the Forms tab once pointed at /assessments/forms).

describe('CLIENT_TABS', () => {
  it.each(CLIENT_TABS.map((t) => [t.label, t] as const))('%s links to a client page address', (_label, tab) => {
    const id = randomUUID();
    expect(clientShellRoute(`/clients/${id}${tab.path}`)).toEqual({ clientId: id, tab: tab.segment, formId: null });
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
