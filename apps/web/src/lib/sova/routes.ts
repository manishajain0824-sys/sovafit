import { ASSISTANT_PAGES } from '@caltracker/shared';

// The only links Sova shows (plan 3.7, G7): a fixed page table (every route a plain page, no GET with side effects)
// and the client and message pages for a real client id. Never a path from model text.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pageLink(topic: string): { href: string; label: string } | null {
  if (!Object.hasOwn(ASSISTANT_PAGES, topic)) return null;
  const page = ASSISTANT_PAGES[topic as keyof typeof ASSISTANT_PAGES];
  return { href: page.route, label: `Open ${page.page}` };
}

export const clientLink = (clientId: string): string | null => (UUID.test(clientId) ? `/clients/${clientId}` : null);

export const messagesLink = (clientId: string): string | null => (UUID.test(clientId) ? `/messages/${clientId}` : null);
