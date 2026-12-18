import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the Supabase client: every rpc is recorded, and `respond` decides what it returns.
type Call = { fn: string; args: Record<string, unknown> };
type Result = { data?: unknown; error?: { code?: string; message: string } | null };
const calls: Call[] = [];
const removed: string[][] = [];
let respond: (call: Call) => Result = () => ({ data: null, error: null });
const supabase = {
  rpc: (fn: string, args: Record<string, unknown>) => {
    const call = { fn, args };
    calls.push(call);
    return Promise.resolve({ data: null, error: null, ...respond(call) });
  },
  storage: { from: () => ({ remove: (paths: string[]) => (removed.push(paths), Promise.resolve({ data: [], error: null })) }) },
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: WS }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { deleteRecipe, saveRecipe, shareRecipe, unshareRecipe } from './actions';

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
