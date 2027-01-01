import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/use-sheet-on-load', () => ({ useSheetOnLoad: () => undefined }));
vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => null }));
vi.mock('../row-actions', () => ({ RemoveClientDialog: () => null }));
vi.mock('@/components/back-link', () => ({ BackLink: () => null }));
vi.mock('@/components/more-menu', () => ({ MoreMenu: () => null }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { ClientHeader } from './client-header';

const maya = { id: 'c1', name: 'Maya Torres', firstName: 'Maya', removedAt: null };
const html = (client: Parameters<typeof ClientHeader>[0]['client']) => renderToStaticMarkup(<ClientHeader client={client} />);

describe('"Turned off AI" on the client page', () => {
  it('shows when the client switched Sova off, and its explanation is reachable without a mouse', () => {
    const on = html({ ...maya, aiOff: true });
    expect(on).toContain('Turned off AI');
    expect(on).toContain('Maya turned off Sova for their data. Sova won’t read their workouts or messages, or draft for them. You still see everything.');
    expect(on).toMatch(/tabindex="0"[^>]*aria-describedby="ai-off-tip"/);
    expect(on).toContain('id="ai-off-tip" role="tooltip"');
  });
  it('the explanation names the client, so it is not marked safe for session recordings', () => {
    expect(html({ ...maya, aiOff: true })).not.toMatch(/id="ai-off-tip"[^>]*data-ph-safe/);
  });
  it('not for anyone else, nor for a past client', () => {
    expect(html(maya)).not.toContain('Turned off AI');
    expect(html({ ...maya, aiOff: true, removedAt: '2026-12-01T00:00:00Z' })).not.toContain('Turned off AI');
  });
});
