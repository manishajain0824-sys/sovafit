import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the Supabase client: every rpc is recorded, and `respond` decides what it returns.
type Call = { fn: string; args: Record<string, unknown> };
type Result = { data?: unknown; error?: { code?: string; message: string } | null };
const calls: Call[] = [];
const removed: string[][] = [];
let respond: (call: Call) => Result = () => ({ data: null, error: null });
let labelRows: Result = { data: [], error: null };
const labelReads: string[][] = [];
let labelHangs = false;
const invokes: { name: string; body: Record<string, unknown> }[] = [];
let usdaAnswer: Result = { data: null, error: { message: 'no USDA here' } };
// Client share rows as the server holds them, per share table.
let shareRows: Record<string, string[]> = {};
let shareReadFails = false;
const shareReads: { table: string; filters: Record<string, string> }[] = [];
function shareQuery(table: string) {
  const filters: Record<string, string> = {};
  const q = {
    eq: (column: string, value: string) => ((filters[column] = value), q),
    order: () => q,
    limit: (n: number) => {
      shareReads.push({ table, filters });
      if (shareReadFails) return Promise.resolve({ data: null, error: { message: 'down' } });
      return Promise.resolve({ data: (shareRows[table] ?? []).slice(0, n).map((client_id) => ({ client_id })), error: null });
    },
  };
  return q;
}
/** An rpc answer that also removes the rows, as the unshare functions do. */
function removingShares({ fn, args }: Call): Result {
  const table = fn === 'unshare_recipe' ? 'recipe_shares' : fn === 'unshare_coach_meal' ? 'coach_meal_shares' : null;
  if (table) shareRows[table] = (shareRows[table] ?? []).filter((c) => !(args.p_client_ids as string[]).includes(c));
  return { data: null, error: null };
}
const supabase = {
  rpc: (fn: string, args: Record<string, unknown>) => {
    const call = { fn, args };
    calls.push(call);
    return Promise.resolve({ data: null, error: null, ...respond(call) });
  },
  // searchIngredients: the coach's own foods (none here), then the label numbers of the regional foods found.
  from: (table: string) => ({
    select: () => {
      if (table.endsWith('_shares')) return shareQuery(table);
      const none = { eq: () => none, is: () => none, ilike: () => none, limit: () => Promise.resolve({ data: [], error: null }) };
      // As the real client: the answer, or an error once the time limit passes.
      const label = {
        in: (_c: string, ids: string[]) => ({
          abortSignal: (limit: AbortSignal) => {
            labelReads.push(ids);
            if (!labelHangs) return Promise.resolve(labelRows);
            return new Promise((done) => limit.addEventListener('abort', () => done({ data: null, error: { message: 'AbortError' } })));
          },
        }),
      };
      return table === 'foods' ? none : label;
    },
  }),
  functions: { invoke: (name: string, opts: { body: Record<string, unknown> }) => (invokes.push({ name, body: opts.body }), Promise.resolve(usdaAnswer)) },
  storage: { from: () => ({ remove: (paths: string[]) => (removed.push(paths), Promise.resolve({ data: [], error: null })) }) },
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: WS }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { deleteRecipe, saveRecipe, searchIngredients, searchRecipeFoods, searchUsdaFoods, shareRecipe, shareSeveral, turnAllOff, unshareEveryone, unshareMeal, unshareRecipe } from './actions';

const WS = '00000000-0000-4000-8000-000000000001';
const REC = '00000000-0000-4000-8000-000000000002';
const PHOTO = '00000000-0000-4000-8000-000000000003';
const OLD = '00000000-0000-4000-8000-000000000004';
const FV = '00000000-0000-4000-8000-000000000005';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const base = {
  id: REC,
  name: 'Chicken rice bowl',
  yieldServings: '4',
  cookedWeightG: '',
  howTo: '1. Cook.',
  description: ' Bright and quick. ',
  categories: ['vegetarian' as const],
  prepMinutes: '10',
  cookMinutes: '',
  ingredients: [{ foodVersionId: FV, servingLabel: '100 g', quantity: 2 }],
  photo: null,
  dropPaths: [] as string[],
};

beforeEach(() => {
  calls.length = 0;
  removed.length = 0;
  labelReads.length = 0;
  shareRows = {};
  shareReadFails = false;
  shareReads.length = 0;
  respond = () => ({ data: { recipe_id: REC, version_id: 'v' }, error: null });
});

describe('saveRecipe', () => {
  it("saves through save_recipe in the coach's own workspace", async () => {
    await expect(saveRecipe(base)).resolves.toEqual({ ok: true, recipeId: REC });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.fn).toBe('save_recipe');
    expect(calls[0]?.args.p_recipe).toMatchObject({ workspace_id: WS, id: REC, name: 'Chicken rice bowl', yield_servings: 4, cooked_weight_g: null, description: 'Bright and quick.', categories: ['vegetarian'], prep_minutes: 10, cook_minutes: null });
    expect(calls[0]?.args.p_ingredients).toEqual([{ food_version_id: FV, serving_label: '100 g', quantity: 2 }]);
  });

  it('refuses a description over 500 characters or not text, before calling the database', async () => {
    await expect(saveRecipe({ ...base, description: 'x'.repeat(501) })).resolves.toMatchObject({ ok: false });
    await expect(saveRecipe({ ...base, description: 5 as unknown as string })).resolves.toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it('refuses bad details before calling the database', async () => {
    await expect(saveRecipe({ ...base, name: ' ' })).resolves.toEqual({ ok: false, code: 'recipe_details_invalid' });
    await expect(saveRecipe({ ...base, ingredients: [] })).resolves.toEqual({ ok: false, code: 'recipe_details_invalid' });
    await expect(saveRecipe({ ...base, id: 'nope' })).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(saveRecipe({ ...base, ingredients: [{ foodVersionId: 'x', servingLabel: 'g', quantity: 1 }] })).resolves.toEqual({ ok: false, code: 'request_invalid' });
    expect(calls).toHaveLength(0);
  });

  it("only accepts this recipe's own photo files", async () => {
    const good = { path: `${WS}/${REC}-${PHOTO}.webp`, thumbPath: `${WS}/${REC}-${PHOTO}-thumb.webp`, width: 800, height: 600 };
    await expect(saveRecipe({ ...base, photo: good })).resolves.toMatchObject({ ok: true });
    expect(calls[0]?.args.p_recipe).toMatchObject({ photo: { path: good.path, thumb_path: good.thumbPath, width: 800, height: 600 } });
    calls.length = 0;
    const other = { ...good, path: `${WS}/${OLD}-${PHOTO}.webp` };
    await expect(saveRecipe({ ...base, photo: other })).resolves.toEqual({ ok: false, code: 'recipe_photo_failed' });
    const meta = { ...good, path: `${WS}/${REC}-.*.webp`, thumbPath: `${WS}/${REC}-.*-thumb.webp` };
    await expect(saveRecipe({ ...base, photo: meta })).resolves.toEqual({ ok: false, code: 'recipe_photo_failed' });
    const wrongWs = { ...good, path: `${OLD}/${REC}-${PHOTO}.webp`, thumbPath: `${OLD}/${REC}-${PHOTO}-thumb.webp` };
    await expect(saveRecipe({ ...base, photo: wrongWs })).resolves.toEqual({ ok: false, code: 'recipe_photo_failed' });
    await expect(saveRecipe({ ...base, photo: { ...good, thumbPath: 'x' } })).resolves.toEqual({ ok: false, code: 'recipe_photo_failed' });
    expect(calls).toHaveLength(0);
  });

  it('maps database refusals to plain codes', async () => {
    const cases: [string, string][] = [
      ['42501', 'recipe_not_found'],
      ['22023', 'recipe_details_invalid'],
      ['23514', 'recipe_photo_failed'],
      ['54000', 'recipe_limit_reached'],
      ['PT429', 'rate_limited'],
      ['XX000', 'recipe_save_failed'],
    ];
    for (const [code, want] of cases) {
      respond = () => ({ error: { code, message: 'm' } });
      await expect(saveRecipe(base)).resolves.toEqual({ ok: false, code: want });
    }
  });

  it('deletes only the recipe\'s own old photo files after a good save', async () => {
    const mine = `${WS}/${REC}-${OLD}.webp`;
    await saveRecipe({ ...base, dropPaths: [mine, `${mine.replace('.webp', '-thumb.webp')}`, `${WS}/${PHOTO}-${OLD}.webp`, '../etc'] });
    expect(removed).toEqual([[mine, mine.replace('.webp', '-thumb.webp')]]);
    removed.length = 0;
    respond = () => ({ error: { code: '42501', message: 'm' } });
    await saveRecipe({ ...base, dropPaths: [mine] });
    expect(removed).toEqual([]);
  });
});

describe('deleteRecipe', () => {
  it('asks save_recipe to delete it', async () => {
    await expect(deleteRecipe(REC)).resolves.toEqual({ ok: true });
    expect(calls[0]?.args.p_recipe).toEqual({ workspace_id: WS, id: REC, delete: true });
    await expect(deleteRecipe('x')).resolves.toEqual({ ok: false, code: 'recipe_not_found' });
  });
  it('says so when it fails', async () => {
    respond = () => ({ error: { code: 'XX000', message: 'm' } });
    await expect(deleteRecipe(REC)).resolves.toEqual({ ok: false, code: 'recipe_remove_failed' });
  });
});

describe('shareRecipe / unshareRecipe', () => {
  it('shares with the picked clients and reports how many were new', async () => {
    respond = () => ({ data: 1 });
    await expect(shareRecipe(REC, [C1, C2])).resolves.toEqual({ ok: true, count: 1 });
    expect(calls[0]).toEqual({ fn: 'share_recipe', args: { p_recipe_id: REC, p_client_ids: [C1, C2] } });
  });
  it('removes duplicates, and sends nothing for an empty or bad list', async () => {
    respond = () => ({ data: 1 });
    await shareRecipe(REC, [C1, C1]);
    expect(calls[0]?.args.p_client_ids).toEqual([C1]);
    calls.length = 0;
    await expect(shareRecipe(REC, [])).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(shareRecipe(REC, ['x'])).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(shareRecipe(REC, Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`))).resolves.toEqual({ ok: false, code: 'request_invalid' });
    expect(calls).toHaveLength(0);
  });
  it('maps failures', async () => {
    respond = () => ({ error: { code: '42501', message: 'm' } });
    await expect(shareRecipe(REC, [C1])).resolves.toEqual({ ok: false, code: 'recipe_share_failed' });
    respond = () => ({ error: { code: 'PT429', message: 'rate_limited' } });
    await expect(shareRecipe(REC, [C1])).resolves.toEqual({ ok: false, code: 'rate_limited' });
  });
  it('stops sharing', async () => {
    respond = () => ({ data: 1 });
    await expect(unshareRecipe(REC, [C1])).resolves.toEqual({ ok: true, count: 1 });
    expect(calls[0]).toEqual({ fn: 'unshare_recipe', args: { p_recipe_id: REC, p_client_ids: [C1] } });
    respond = () => ({ error: { code: 'XX000', message: 'm' } });
    await expect(unshareRecipe(REC, [C1])).resolves.toEqual({ ok: false, code: 'recipe_unshare_failed' });
  });
});

describe('searchIngredients', () => {
  const found = { food_id: 'f', version_id: FV, name: 'Rice', brand: null, source_id: 'taco:1', regions: [], score: 1, kcal: 128, protein_g: 2, carbs_g: 28, fat_g: 0, fiber_g: 1, servings: [] };
  const numbers = async () => {
    const r = await searchIngredients('rice');
    return r.ok ? r.foods.map((f) => f.snapshot.per100g) : null;
  };
  beforeEach(() => {
    respond = () => ({ data: [found], error: null });
  });
  it('shows the known label numbers of regional foods', async () => {
    labelRows = { data: [{ id: FV, sugar_g: 0.5, sat_fat_g: null, sodium_mg: 4, micros: null }], error: null };
    expect(await numbers()).toMatchObject([{ kcal: 128, sugar: 0.5, sodium: 4, unknown: ['satFat'] }]);
    expect(labelReads).toEqual([[FV]]);
  });
  it('still shows the foods when that read fails, with those numbers not known', async () => {
    labelRows = { data: null, error: { message: 'x' } };
    expect(await numbers()).toMatchObject([{ kcal: 128, unknown: ['sugar', 'satFat', 'sodium'] }]);
  });
  it('a read that never answers is given up after 3 seconds, and the foods show without those numbers', async () => {
    labelHangs = true;
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    try {
      const shown = numbers();
      await vi.waitFor(() => expect(labelReads).toHaveLength(1));
      expect(timeout).toHaveBeenCalledWith(3000);
      limit.abort();
      expect(await shown).toMatchObject([{ kcal: 128, unknown: ['sugar', 'satFat', 'sodium'] }]);
    } finally {
      labelHangs = false;
      timeout.mockRestore();
    }
  });
  it('asks for no label numbers when no regional food was found', async () => {
    respond = () => ({ data: [], error: null });
    expect(await numbers()).toEqual([]);
    expect(labelReads).toEqual([]);
  });
});

describe('searchRecipeFoods', () => {
  const row = { grp: 'used', pos: 1, food_id: 'f1', version_id: 'v1', kind: 'ref', name: 'Chicken, breast, raw', short_name: 'Chicken breast', detail: 'raw', kcal: 120, protein_g: 22, carbs_g: 0, fat_g: 3, fiber_g: 0, servings: [], default_serving: null, more_total: null };

  it("searches the coach's own workspace, the first page", async () => {
    respond = () => ({ data: [row], error: null });
    const out = await searchRecipeFoods('  chick ');
    expect(calls).toEqual([{ fn: 'search_recipe_foods', args: { p_workspace_id: WS, p_q: 'chick', p_offset: 0, p_limit: 20 } }]);
    expect(out).toMatchObject({ ok: true, hits: [{ group: 'used', shortName: 'Chicken breast', food: { versionId: 'v1' } }] });
  });
  it('asks for a later page for "Show more"', async () => {
    await searchRecipeFoods('chick', 20);
    expect(calls[0]!.args).toMatchObject({ p_offset: 20, p_limit: 20 });
  });
  it('asks nothing for under two characters, and caps a long search at 60', async () => {
    expect(await searchRecipeFoods('c')).toEqual({ ok: true, hits: [] });
    expect(calls).toHaveLength(0);
    await searchRecipeFoods('a'.repeat(200));
    expect(calls[0]!.args.p_q).toHaveLength(60);
  });
  it('refuses a bad page before calling the database', async () => {
    for (const offset of [-20, 1.5, 620]) expect(await searchRecipeFoods('chick', offset)).toMatchObject({ ok: false, code: 'request_invalid' });
    expect(calls).toHaveLength(0);
  });
  it('maps a failure and the rate limit to plain codes', async () => {
    respond = () => ({ error: { code: 'XX000', message: 'boom' } });
    expect(await searchRecipeFoods('chick')).toMatchObject({ ok: false, code: 'ingredient_search_failed' });
    respond = () => ({ error: { code: 'PT429', message: 'rate_limited' } });
    expect(await searchRecipeFoods('chick')).toMatchObject({ ok: false, code: 'rate_limited' });
  });
});

describe('searchUsdaFoods', () => {
  beforeEach(() => {
    invokes.length = 0;
    usdaAnswer = { data: { hits: [{ fdc_id: 11, name: 'Yogurt, Greek', brand: 'Acme', kcal: 90, protein: 10, carbs: 4, fat: 3 }] }, error: null };
  });

  it('asks the live USDA search for the trimmed, capped text', async () => {
    expect(await searchUsdaFoods('  yogurt ')).toMatchObject({ ok: true, hits: [{ fdcId: '11', name: 'Yogurt, Greek', brand: 'Acme', kcal: 90 }] });
    await searchUsdaFoods('a'.repeat(200));
    expect(invokes[0]).toEqual({ name: 'food-search', body: { action: 'search', q: 'yogurt' } });
    expect(invokes[1]!.body.q).toHaveLength(60);
  });

  it('asks nothing for under two characters, and shows nothing when USDA fails', async () => {
    expect(await searchUsdaFoods('y')).toEqual({ ok: true, hits: [] });
    expect(invokes).toHaveLength(0);
    usdaAnswer = { data: null, error: { message: 'down' } };
    expect(await searchUsdaFoods('yogurt')).toEqual({ ok: true, hits: [] });
  });
});

describe('one recipe list sharing', () => {
  const MEAL = '00000000-0000-4000-8000-0000000000e1';

  it('shares several recipes and meals at once and says what changed', async () => {
    respond = () => ({ data: { shares_added: 4, set_to_all: 0 } });
    await expect(shareSeveral({ recipeIds: [REC, REC], mealIds: [MEAL], clientIds: [C1, C2], all: false })).resolves.toEqual({ ok: true });
    expect(calls).toEqual([{ fn: 'share_recipes_and_meals', args: { p_recipe_ids: [REC], p_meal_ids: [MEAL], p_client_ids: [C1, C2], p_all: false } }]);
  });

  it('needs no client ids for all clients', async () => {
    await expect(shareSeveral({ recipeIds: [], mealIds: [MEAL], clientIds: [C1], all: true })).resolves.toEqual({ ok: true });
    expect(calls[0]?.args).toEqual({ p_recipe_ids: [], p_meal_ids: [MEAL], p_client_ids: [], p_all: true });
  });

  it('refuses an empty, oversized or forged request without calling the database', async () => {
    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const bad of [
      { recipeIds: [], mealIds: [], clientIds: [C1], all: false },
      { recipeIds: [REC], mealIds: [], clientIds: [], all: false },
      { recipeIds: many, mealIds: [], clientIds: [C1], all: false },
      { recipeIds: ['nope'], mealIds: [], clientIds: [C1], all: false },
      { recipeIds: [REC], mealIds: [], clientIds: ['nope'], all: false },
    ]) {
      await expect(shareSeveral(bad)).resolves.toMatchObject({ ok: false, code: 'request_invalid' });
    }
    expect(calls).toEqual([]);
  });

  it('turns All clients off only after the ticked clients have their own share', async () => {
    await expect(turnAllOff('recipe', REC, [C1])).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      { fn: 'share_recipes_and_meals', args: { p_recipe_ids: [REC], p_meal_ids: [], p_client_ids: [C1], p_all: false } },
      { fn: 'set_recipe_audience', args: { p_recipe_id: REC, p_audience: 'picked' } },
    ]);
    calls.length = 0;
    await expect(turnAllOff('meal', MEAL, [])).resolves.toEqual({ ok: true });
    expect(calls).toEqual([{ fn: 'set_coach_meal_audience', args: { p_meal_id: MEAL, p_audience: 'picked' } }]);
  });

  it('keeps All clients on when the ticked clients could not be shared with first', async () => {
    respond = () => ({ error: { message: 'no' } });
    await expect(turnAllOff('meal', MEAL, [C1])).resolves.toMatchObject({ ok: false, code: 'recipe_share_failed' });
    expect(calls.map((c) => c.fn)).toEqual(['share_recipes_and_meals']);
  });

  it('unshares from everyone: audience first, then every client share the server holds', async () => {
    shareRows = { recipe_shares: [C1, C2] };
    respond = removingShares;
    await expect(unshareEveryone('recipe', REC)).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      { fn: 'set_recipe_audience', args: { p_recipe_id: REC, p_audience: 'picked' } },
      { fn: 'unshare_recipe', args: { p_recipe_id: REC, p_client_ids: [C1, C2] } },
    ]);
    expect(shareReads[0]).toEqual({ table: 'recipe_shares', filters: { workspace_id: WS, recipe_id: REC } });
  });

  it('unshares a meal from everyone the same way, and needs no unshare call when it has no client shares', async () => {
    shareRows = { coach_meal_shares: [C2] };
    respond = removingShares;
    await expect(unshareEveryone('meal', MEAL)).resolves.toEqual({ ok: true });
    expect(calls.map((c) => c.fn)).toEqual(['set_coach_meal_audience', 'unshare_coach_meal']);
    expect(shareReads[0]).toEqual({ table: 'coach_meal_shares', filters: { workspace_id: WS, coach_meal_id: MEAL } });
    calls.length = 0;
    await expect(unshareEveryone('meal', MEAL)).resolves.toEqual({ ok: true });
    expect(calls.map((c) => c.fn)).toEqual(['set_coach_meal_audience']);
  });

  it('removes a long list of client shares 200 at a time, past one read', async () => {
    const all = Array.from({ length: 1250 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    shareRows = { recipe_shares: all };
    respond = removingShares;
    await expect(unshareEveryone('recipe', REC)).resolves.toEqual({ ok: true });
    const sizes = calls.filter((c) => c.fn === 'unshare_recipe').map((c) => (c.args.p_client_ids as string[]).length);
    expect(sizes).toEqual([200, 200, 200, 200, 200, 200, 50]);
    expect(shareRows.recipe_shares).toEqual([]);
  });

  it('does not report success when the client shares cannot be read or are still there', async () => {
    shareReadFails = true;
    await expect(unshareEveryone('recipe', REC)).resolves.toMatchObject({ ok: false, code: 'recipe_unshare_failed' });
    expect(calls.map((c) => c.fn)).toEqual(['set_recipe_audience']);
    shareReadFails = false;
    shareRows = { recipe_shares: [C1] };
    await expect(unshareEveryone('recipe', REC)).resolves.toMatchObject({ ok: false, code: 'recipe_unshare_failed' });
  });

  it('refuses a forged id before touching the database', async () => {
    await expect(unshareEveryone('recipe', 'nope')).resolves.toMatchObject({ ok: false, code: 'request_invalid' });
    expect(calls).toEqual([]);
    expect(shareReads).toEqual([]);
  });

  it('stops sharing one meal with a client', async () => {
    respond = () => ({ data: 1 });
    await expect(unshareMeal(MEAL, [C1])).resolves.toEqual({ ok: true, count: 1 });
    expect(calls).toEqual([{ fn: 'unshare_coach_meal', args: { p_meal_id: MEAL, p_client_ids: [C1] } }]);
  });

  it('says when the coach is going too fast', async () => {
    respond = () => ({ error: { code: 'PT429', message: 'rate_limited' } });
    await expect(shareSeveral({ recipeIds: [REC], mealIds: [], clientIds: [C1], all: false })).resolves.toMatchObject({ ok: false, code: 'rate_limited' });
    await expect(unshareMeal(MEAL, [C1])).resolves.toMatchObject({ ok: false, code: 'rate_limited' });
  });
});
