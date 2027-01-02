import { describe, expect, it, vi } from 'vitest';
import { createRecipeShareController, type ShareApi } from './recipe-share-controller';
import { RecipeShareError, type RecipeShare } from './community-recipes-api';

vi.mock('./supabase', () => ({ supabase: {} }));

const live: RecipeShare = { isSavedCopy: false, reshareBlocked: false, shares: [{ id: 's1', stopReason: null, sourceUpdatedAt: 'a', sharedAt: 'b' }] };
const none: RecipeShare = { isSavedCopy: false, reshareBlocked: false, shares: [] };

function setup(over: Partial<ShareApi> = {}) {
  let n = 0;
  const api: ShareApi = {
    load: vi.fn(() => Promise.resolve(none)),
    share: vi.fn(() => Promise.resolve()),
    update: vi.fn(() => Promise.resolve()),
    stop: vi.fn(() => Promise.resolve()),
    ...over,
  };
  const c = createRecipeShareController(api, () => `post-${++n}`);
  return { api, c };
}
const refused = (code: string, noSignal = false) => new RecipeShareError(code, noSignal);

describe('sharing my recipe', () => {
  it('shares with the words from the sheet, closes it and reads the share again', async () => {
    const { api, c } = setup();
    c.openSheet();
    await c.share('Lunch');
    expect(api.share).toHaveBeenCalledWith('post-1', 'Lunch');
    expect(c.get()).toMatchObject({ sheetOpen: false, sheetError: null, busy: null, info: none });
  });

  it('a failed share stays in the sheet, and trying again sends the same post id', async () => {
    const share = vi.fn(async () => Promise.reject(refused('TypeError: Network request failed', true)));
    const { c } = setup({ share });
    c.openSheet();
    await c.share('');
    expect(c.get()).toMatchObject({ sheetOpen: true, sheetError: 'Couldn’t share the recipe. Nothing was shared.' });
    await c.share('');
    expect(share.mock.calls.map((a) => (a as unknown[])[0])).toEqual(['post-1', 'post-1']);
  });

  it('a used post id is replaced before the next try', async () => {
    const share = vi.fn(async () => Promise.reject(refused('post_id_used')));
    const { c } = setup({ share });
    c.openSheet();
    await c.share('');
    await c.share('');
    expect(share.mock.calls.map((a) => (a as unknown[])[0])).toEqual(['post-1', 'post-2']);
  });

  it('the daily cap has its own words; already shared or removed by the coach closes the sheet and reads again', async () => {
    const cap = setup({ share: async () => Promise.reject(refused('share_limit')) });
    cap.c.openSheet();
    await cap.c.share('');
    expect(cap.c.get().sheetError).toBe('You can share 10 recipes a day.');

    for (const code of ['already_shared', 'removed_by_coach']) {
      const s = setup({ share: async () => Promise.reject(refused(code)) });
      s.c.openSheet();
      await s.c.share('');
      expect(s.c.get().sheetOpen).toBe(false);
      expect(s.api.load).toHaveBeenCalled();
    }
  });

  it('a second tap while one is going does nothing', async () => {
    const { api, c } = setup();
    c.openSheet();
    await Promise.all([c.share(''), c.share('')]);
    expect(api.share).toHaveBeenCalledTimes(1);
  });

  it('update sends the live share and says the group sees it', async () => {
    const { api, c } = setup({ load: () => Promise.resolve(live) });
    await c.load();
    await c.update();
    expect(api.update).toHaveBeenCalledWith('s1');
    expect(c.get().toast).toBe('Your group now sees this version');
    c.hideToast();
    expect(c.get().toast).toBeNull();
  });

  it('a failed update or stop is kept until the next try', async () => {
    let fail = true;
    const run = async () => (fail ? Promise.reject(refused('boom')) : undefined);
    const { c } = setup({ load: () => Promise.resolve(live), update: run, stop: run });
    await c.load();
    await c.update();
    expect(c.get().failure).toEqual({ action: 'update', message: 'Couldn’t update the shared recipe. Please try again.' });
    await c.stop();
    expect(c.get().failure).toEqual({ action: 'stop', message: 'Couldn’t stop sharing. It is still shared.' });
    fail = false;
    await c.stop();
    expect(c.get().failure).toBeNull();
    expect(c.get().toast).toBeNull();
  });

  it('no signal is offline until a read works again, and keeps what was last read', async () => {
    let down = false;
    const load = () => (down ? Promise.reject(refused('x', true)) : Promise.resolve(live));
    const { c } = setup({ load, update: async () => Promise.reject(refused('x', true)) });
    await c.load();
    down = true;
    await c.load();
    expect(c.get()).toMatchObject({ offline: true, info: live });
    down = false;
    await c.load();
    expect(c.get().offline).toBe(false);
    await c.update();
    expect(c.get().offline).toBe(true);
  });

  it('an older read never overwrites a newer one', async () => {
    const answers: ((s: RecipeShare) => void)[] = [];
    const { c } = setup({ load: () => new Promise<RecipeShare>((r) => answers.push(r)) });
    const first = c.load();
    const second = c.load();
    answers[1](live);
    answers[0](none);
    await Promise.all([first, second]);
    expect(c.get().info).toBe(live);
  });
});
