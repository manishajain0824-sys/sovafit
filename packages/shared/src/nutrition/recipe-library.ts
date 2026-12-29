// The one recipe list (coach web): recipes and coach Meals together, who has each, and what the share sheet asks for.
import { idsToShare, shareButtonLabel, type RecipeAudience, type ShareClient } from './recipe-form';

export type LibraryKind = 'recipe' | 'meal';

export type LibraryItem = {
  kind: LibraryKind;
  id: string;
  name: string;
  /** null when the coach never gave the number (a Meal may have none). */
  kcal: number | null;
  protein: number | null;
  audience: RecipeAudience;
  /** Ids of current clients with their own share. Kept while the item is for all clients. */
  sharedWith: string[];
  updatedAt: string;
};

type Person = { id: string; name: string };
type Held = Pick<LibraryItem, 'audience' | 'sharedWith'>;

/** The most items one share call takes (share_recipes_and_meals). */
export const MAX_SHARE_ITEMS = 100;

export const libraryKey = (item: Pick<LibraryItem, 'kind' | 'id'>): string => `${item.kind}:${item.id}`;

/** One list: newest edit first, then by name. */
export function libraryList<T extends LibraryItem>(recipes: readonly T[], meals: readonly T[]): T[] {
  return [...recipes, ...meals].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.name.localeCompare(b.name));
}

const oneDecimal = (n: number): number => Math.round(n * 10) / 10;

/** "440 kcal · 50 g protein". Only the numbers the item has; null when it has none. */
export function libraryNumbersLine(kcal: number | null, protein: number | null): string | null {
  const parts = [
    kcal === null ? null : `${Math.round(kcal).toLocaleString('en-US')} kcal`,
    protein === null ? null : `${oneDecimal(protein)} g protein`,
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

export const libraryCountLabel = (n: number): string => (n === 1 ? '1 recipe' : `${n} recipes`);
export const chosenLabel = (n: number): string => `${n} chosen`;
export const shareRecipesLabel = (n: number): string => (n === 0 ? 'Share recipes' : `Share ${libraryCountLabel(n)}`);
export const shareRecipesTitle = (n: number): string => `${shareRecipesLabel(n)} with`;

/** Tick or untick one item; no new tick past what one share can carry. */
export function toggleChosen(chosen: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(chosen);
  if (next.has(key)) next.delete(key);
  else if (next.size < MAX_SHARE_ITEMS) next.add(key);
  return next;
}

/** Sheet rows: a client is locked ("Has it") only when they already have every chosen item. */
export function bulkShareClients(clients: readonly Person[], items: readonly Held[]): ShareClient[] {
  return clients.map((c) => ({
    id: c.id,
    name: c.name,
    hasIt: items.length > 0 && items.every((i) => i.audience === 'all' || i.sharedWith.includes(c.id)),
  }));
}

export const shareSheetButtonLabel = (all: boolean, picked: number): string => (all ? 'Share with all clients' : shareButtonLabel(picked));

/** What one share of several items sends. It only adds: "all clients" needs no client ids. */
export function shareRequest(items: readonly Pick<LibraryItem, 'kind' | 'id'>[], clients: readonly ShareClient[], picked: ReadonlySet<string>, all: boolean) {
  return {
    recipeIds: items.filter((i) => i.kind === 'recipe').map((i) => i.id),
    mealIds: items.filter((i) => i.kind === 'meal').map((i) => i.id),
    clientIds: all ? [] : idsToShare(picked, clients),
    all,
  };
}

/** Who stops seeing an item when "All clients" is turned off: no share of their own and not picked now. */
export function clientsLosingAccess(clients: readonly Pick<Person, 'id'>[], sharedWith: readonly string[], picked: ReadonlySet<string>): number {
  const kept = new Set(sharedWith);
  return clients.filter((c) => !kept.has(c.id) && !picked.has(c.id)).length;
}

export const stopSeeingTitle = (n: number, name: string): string => `${n === 1 ? '1 client' : `${n} clients`} will stop seeing ${name}`;
