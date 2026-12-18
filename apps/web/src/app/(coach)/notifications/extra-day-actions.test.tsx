import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({ markAllNotificationsRead: vi.fn(), markNotificationRead: vi.fn() }));
vi.mock('../calculators/macro-actions', () => ({ reviewGoalChange: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));

import { ExtraDayActions } from './bell';

const item = { id: 'n1', clientId: 'c1', clientFirstName: 'Sam', initials: 'S', line: 'x', href: '/clients/c1/nutrition', when: 'now', unread: true };
const extra = { editHref: '/clients/c1/nutrition#week-plan', rescheduleHref: '/clients/c1/training' };

describe('extra workout day actions', () => {
  it('offers the four actions, leading to existing coach pages', () => {
    const html = renderToStaticMarkup(<ExtraDayActions item={item} extra={extra} onNavigate={() => {}} onDismiss={() => {}} />);
    for (const t of ['Open energy week', 'Edit week plan', 'Reschedule workout', 'Dismiss']) expect(html).toContain(t);
    for (const h of ['href="/clients/c1/nutrition"', 'href="/clients/c1/nutrition#week-plan"', 'href="/clients/c1/training"']) expect(html).toContain(h);
  });
  it('has no Dismiss once the line is read', () => {
    expect(renderToStaticMarkup(<ExtraDayActions item={{ ...item, unread: false }} extra={extra} onNavigate={() => {}} onDismiss={() => {}} />)).not.toContain('Dismiss');
  });
});
