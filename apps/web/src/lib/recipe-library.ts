// Server read for the one recipe list: coach recipes and coach Meals together, with the clients each is shared with.
import { libraryKey, libraryList, readAllPages, type LibraryItem, type LibraryKind, type RecipeCategory } from '@caltracker/shared';
import { listCoachMeals } from '@/lib/coach-meals';
import { listRecipes } from '@/lib/recipes';
import { createServerSupabase } from '@/lib/supabase/server';

export type LibraryRow = LibraryItem & { thumbUrl: string | null; categories: RecipeCategory[] };
export type LibraryClient = { id: string; name: string };

/** Current clients of the workspace, by name. */
export async function listLibraryClients(workspaceId: string): Promise<LibraryClient[]> {
  const supabase = await createServerSupabase();
  const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  const ids = members.data.map((m) => m.user_id);
  if (ids.length === 0) return [];
  const profiles = await supabase.from('profiles').select('id, full_name').in('id', ids);
  if (profiles.error) throw new Error(`Could not load clients: ${profiles.error.message}`);
  return profiles.data.map((p) => ({ id: p.id, name: p.full_name || 'Client' })).sort((a, b) => a.name.localeCompare(b.name));
}

type Share = { key: string; clientId: string };

/** Every share row of the workspace. Read in pages: one request returns at most 1,000 rows. */
async function listShares(workspaceId: string): Promise<Share[]> {
  const supabase = await createServerSupabase();
  const share = (kind: LibraryKind, id: string, clientId: string): Share => ({ key: libraryKey({ kind, id }), clientId });
  const [recipes, meals] = await Promise.all([
    readAllPages(async (from, to) => {
      const { data, error } = await supabase
        .from('recipe_shares')
        .select('recipe_id, client_id')
        .eq('workspace_id', workspaceId)
        .order('recipe_id')
        .order('client_id')
        .range(from, to);
      if (error) throw new Error(`Could not load shares: ${error.message}`);
      return data.map((s) => share('recipe', s.recipe_id, s.client_id));
    }),
    readAllPages(async (from, to) => {
      const { data, error } = await supabase
        .from('coach_meal_shares')
        .select('coach_meal_id, client_id')
        .eq('workspace_id', workspaceId)
        .order('coach_meal_id')
        .order('client_id')
        .range(from, to);
      if (error) throw new Error(`Could not load shares: ${error.message}`);
      return data.map((s) => share('meal', s.coach_meal_id, s.client_id));
    }),
  ]);
  return [...recipes, ...meals];
}

/** The one list and the clients it can be shared with. A share of someone who is no longer a client is not counted. */
export async function listLibrary(workspaceId: string): Promise<{ items: LibraryRow[]; clients: LibraryClient[] }> {
  const [recipes, meals, clients, shares] = await Promise.all([
    listRecipes(workspaceId),
    listCoachMeals(workspaceId),
    listLibraryClients(workspaceId),
    listShares(workspaceId),
  ]);
  const current = new Set(clients.map((c) => c.id));
  const sharedWith = new Map<string, string[]>();
  for (const s of shares) {
    if (!current.has(s.clientId)) continue;
    const list = sharedWith.get(s.key);
    if (list) list.push(s.clientId);
    else sharedWith.set(s.key, [s.clientId]);
  }
  const who = (kind: LibraryKind, id: string) => sharedWith.get(libraryKey({ kind, id })) ?? [];

  const items = libraryList<LibraryRow>(
    recipes.map((r) => ({
      kind: 'recipe',
      id: r.id,
      name: r.name,
      kcal: r.perServing?.kcal ?? null,
      protein: r.perServing?.protein ?? null,
      audience: r.audience,
      sharedWith: who('recipe', r.id),
      updatedAt: r.updatedAt,
      thumbUrl: r.thumbUrl,
      categories: r.categories,
    })),
    meals.map((m) => ({
      kind: 'meal',
      id: m.id,
      name: m.name,
      kcal: m.macros.calories,
      protein: m.macros.protein,
      audience: m.audience,
      sharedWith: who('meal', m.id),
      updatedAt: m.updatedAt,
      thumbUrl: m.thumbUrl,
      categories: [],
    })),
  );
  return { items, clients };
}
