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

export const workoutLink = (workoutId: string): string | null => (UUID.test(workoutId) ? `/workouts/${workoutId}` : null);

export const mealPlanLink = (planId: string): string | null => (UUID.test(planId) ? `/nutrition/plans/${planId}` : null);
export const recipeLink = (recipeId: string): string | null => (UUID.test(recipeId) ? `/nutrition/recipes/${recipeId}` : null);
export const clientSettingsLink = (clientId: string): string | null => (UUID.test(clientId) ? `/clients/${clientId}/settings` : null);
export const clientNutritionLink = (clientId: string): string | null => (UUID.test(clientId) ? `/clients/${clientId}/nutrition` : null);

/** The client's calendar, at the week of `date` when there is one. */
export const calendarLink = (clientId: string, date: string | null): string | null =>
  UUID.test(clientId) ? `/clients/${clientId}/training${date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `?from=${date}` : ''}` : null;

// Page addresses a reply may hold. They are never links, so the coach sees the page's name instead (a model writes
// "(/workouts)" whatever it is told). Only real pages match: "(/side)" and "and/or" are ordinary words.
const ROUTE_NAMES = new Map<string, string>(
  [...new Set(Object.values(ASSISTANT_PAGES).map((p) => p.route))].map((r) => [r, r === '/profile' ? 'Profile' : r[1]!.toUpperCase() + r.slice(2)]),
);
const ADDRESS = `(?:https?://(?:www\\.)?sovafit\\.app|(?<![\\w/.)]))(${[...ROUTE_NAMES.keys()].join('|')})(?![\\w-])(?:[/?#][\\w/?#=&%-]*)?`;
const LINKED = new RegExp(`\\[([^\\]\\n]+)\\]\\(${ADDRESS}\\)`, 'g');
const IN_BRACKETS = new RegExp(`[ \\t]*\\(\\s*\`?${ADDRESS}\`?\\s*\\)`, 'g');
const BARE = new RegExp(`\`?${ADDRESS}\`?`, 'g');

/** The same text with page addresses taken out, or replaced with the page's name where the address stood alone. */
export const withoutAddresses = (text: string): string =>
  text
    .replace(LINKED, '$1')
    .replace(IN_BRACKETS, '')
    .replace(BARE, (_, route: string) => ROUTE_NAMES.get(route) ?? '');
