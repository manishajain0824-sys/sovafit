import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeItem } from '../../lib/recipes-logic';
import type { ShareView } from '../../lib/recipe-share-controller';

// Sharing on my recipe (approved drawings 1-5, 17, 26, 32-38), called as functions (no renderer).
let large = false;
let pad = false;
let gate = true;
let community: { community: object | null; removed: boolean };
let view: ShareView;
const actions = { openSheet: vi.fn(), closeSheet: vi.fn(), share: vi.fn(), update: vi.fn(), stop: vi.fn(), load: vi.fn(), hideToast: vi.fn() };
const alert = vi.fn();
let asked: unknown[] = [];

vi.mock('react', async (orig) => ({ ...(await orig<object>()), useState: (v: unknown) => [v, () => undefined], useEffect: () => undefined, useRef: () => ({ current: null }) }));
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'ios', get isPad() { return pad; } },
  Alert: { alert: (...a: unknown[]) => void alert(...a) },
  Pressable: 'Pressable', Text: 'Text', View: 'View', ScrollView: 'ScrollView', TextInput: 'TextInput',
}));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => large }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light', colors: {} }) }));
vi.mock('@/lib/recipe-look', () => ({ accentTint: () => ({}) }));
vi.mock('@/lib/use-community', () => ({ useCommunity: () => community }));
vi.mock('@/lib/use-new-stickers', () => ({ useCommunityRecipes: () => gate }));
vi.mock('@/lib/use-recipe-share', () => ({ useRecipeShare: (...a: unknown[]) => ((asked = a), { view, actions: a[1] ? actions : null }) }));
vi.mock('@/lib/recipe-share-logic', () => import('../../lib/recipe-share-logic'));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, contentMaxWidth: 640, sheetFill: 'fill' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {}, overline: {} } }));
vi.mock('./icons', () => ({ ChevronIcon: 'ChevronIcon', InfoIcon: 'InfoIcon', RefreshIcon: 'RefreshIcon', ShareIcon: 'ShareIcon', TickMark: 'TickMark' }));
vi.mock('./shopping-parts', () => ({ useKeyboardHeight: () => 0 }));
vi.mock('@/components/ui', () => ({ Button: 'Button', ErrorText: 'ErrorText', Toast: 'Toast' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('@/components/ui/nav-buttons', () => ({ SheetHeader: 'SheetHeader' }));
vi.mock('@/components/coach/icons', () => ({ PeopleIcon: 'PeopleIcon' }));

// Not a hook here: every hook it calls is mocked.
const { useRecipeSharing: sharing } = await import('./recipe-sharing');
const { RecipeShareRow } = await import('./recipe-share-row');
const { RecipeShareSheet } = await import('./recipe-share-sheet');
const { shareRow } = await import('../../lib/recipe-share-logic');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') walk((el.type as (p: unknown) => unknown)(el.props), out);
    else {
      out.push(el);
      walk(el.props.children, out);
    }
  }
  return out;
};
const text = (n: unknown): string =>
  Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' ? n : n && typeof n === 'object' && 'props' in n ? text((n as El).props.children) : '';
const flat = (s: unknown): Record<string, unknown> => Object.assign({}, ...([s].flat(3).filter(Boolean) as object[])) as Record<string, unknown>;
const byId = (els: El[], id: string) => els.find((e) => e.props.testID === id);

const recipe = { id: 'r1', ownerRole: 'client', ownerId: 'me', updatedAt: '2026-12-30T10:00:00Z', photo: null } as unknown as RecipeItem;
const share = (sharedAt: string, sourceUpdatedAt: string, stopReason: 'coach' | null = null) => ({ id: 's1', stopReason, sourceUpdatedAt, sharedAt });
const info = (shares: ReturnType<typeof share>[] = []) => ({ isSavedCopy: false, reshareBlocked: false, shares });
const idle = (over: Partial<ShareView> = {}): ShareView => ({ info: info(), offline: false, busy: null, failure: null, sheetOpen: false, sheetError: null, toast: null, ...over });

beforeEach(() => {
  large = false;
  pad = false;
  gate = true;
  community = { community: { id: 'c' }, removed: false };
  view = idle();
  vi.clearAllMocks();
});

const row = () => walk(sharing(recipe, 'me').row);

describe('where sharing shows', () => {
  it('on my own recipe, once switched on and while I am in the community', () => {
    expect(byId(row(), 'recipe-share')).toBeDefined();
    expect(asked).toEqual(['me', 'r1', recipe.updatedAt]);
  });

  it('nothing is shown or read while the switch is off, outside the community, or on a recipe that is not mine', () => {
    const none = (r: RecipeItem | null = recipe) => {
      expect(sharing(r, 'me')).toEqual({ row: null, sheet: null, toast: null });
      expect(asked[1]).toBeNull();
    };
    gate = false;
    none();
    gate = true;
    community = { community: null, removed: false };
    none();
    community = { community: { id: 'c' }, removed: true };
    none();
    community = { community: { id: 'c' }, removed: false };
    none({ ...recipe, ownerRole: 'coach' });
    none({ ...recipe, ownerId: 'someone' });
    none(null);
  });

  it('nothing before the first read, and nothing for a copy saved from someone', () => {
    view = idle({ info: null });
    expect(row()).toEqual([]);
    view = idle({ info: { ...info(), isSavedCopy: true } });
    expect(row()).toEqual([]);
  });

  it('stopping asks first, in the drawn words; a failed stop is tried again without asking', () => {
    view = idle({ info: info([share('2026-12-30T11:00:00Z', recipe.updatedAt)]) });
    (byId(row(), 'recipe-share-stop')!.props.onPress as () => void)();
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, { text: string; style: string; onPress?: () => void }[]];
    expect([title, body]).toEqual(['Stop sharing this recipe?', 'It leaves Recipes › Shared and its post is removed. Your recipe stays in Mine. Copies others saved stay with them.']);
    expect(buttons.map((b) => [b.text, b.style])).toEqual([['Cancel', 'cancel'], ['Stop sharing', 'destructive']]);
    expect(actions.stop).not.toHaveBeenCalled();
    buttons[1].onPress!();
    expect(actions.stop).toHaveBeenCalledTimes(1);

    view = { ...view, failure: { action: 'stop', message: 'no' } };
    (byId(row(), 'recipe-share-stop')!.props.onPress as () => void)();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(actions.stop).toHaveBeenCalledTimes(2);
  });

  it('the toast after Update', () => {
    view = idle({ toast: 'Your group now sees this version' });
    const toast = sharing(recipe, 'me').toast as unknown as El;
    expect(toast.props.message).toBe('Your group now sees this version');
  });
});

describe('the share row', () => {
  const draw = (state: Parameters<typeof shareRow>[0]['state'], over: Partial<Parameters<typeof shareRow>[0]> = {}) =>
    walk(RecipeShareRow({ row: shareRow({ state, offline: false, failure: null, ...over })!, busy: false, onShare: () => undefined, onUpdate: () => undefined, onStop: () => undefined }));

  it('at the largest text the icons go and the buttons sit one under another', () => {
    expect(draw('changed').map((e) => e.type)).toContain('RefreshIcon');
    expect(draw('not_shared').map((e) => e.type)).toContain('ChevronIcon');
    large = true;
    const changed = draw('changed');
    expect(draw('not_shared').map((e) => e.type)).not.toContain('ChevronIcon');
    expect(draw('not_shared').map((e) => e.type)).not.toContain('ShareIcon');
    const buttons = changed.find((e) => e.type === 'View' && walk(e.props.children).some((c) => c.props.testID === 'recipe-share-stop') && flat(e.props.style).flexWrap === 'wrap')!;
    expect(flat(buttons.props.style).flexDirection).toBe('column');
  });

  it('offline it is greyed, says why and cannot be tapped', () => {
    const els = draw('not_shared', { offline: true });
    expect(byId(els, 'recipe-share')!.props.disabled).toBe(true);
    expect(text(byId(els, 'recipe-share-why'))).toBe('No signal. Sharing needs a connection.');
    const changed = draw('changed', { offline: true });
    expect([byId(changed, 'recipe-share-update')!.props.disabled, byId(changed, 'recipe-share-stop')!.props.disabled]).toEqual([true, true]);
  });

  it('a failed update shows the box, counted as a failed share; a failed stop as a failed stop', () => {
    expect(byId(draw('changed', { failure: { action: 'update', message: 'no' } }), 'recipe-share-error')!.props.code).toBe('recipe_share_failed');
    for (const state of ['changed', 'shared'] as const)
      expect(byId(draw(state, { failure: { action: 'stop', message: 'no' } }), 'recipe-share-error')!.props.code).toBe('recipe_unshare_failed');
  });
});

describe('the sheet before sharing', () => {
  const draw = (over: { hasPhoto?: boolean; error?: string | null } = {}) =>
    walk(RecipeShareSheet({ visible: true, hasPhoto: false, busy: false, error: null, onShare: () => undefined, onClose: () => undefined, ...over }));

  it('says who sees it and what they see, and only then offers Share', () => {
    const els = draw();
    const words = text(els.filter((e) => e.type === 'Text'));
    for (const line of ['Only your coach’s group sees this', 'Ingredients, including foods you made', 'none on this one', 'Not shared: your food log']) expect(words).toContain(line);
    expect(byId(els, 'share-sheet-share')!.props.title).toBe('Share');
    expect(text(draw({ hasPhoto: true }).filter((e) => e.type === 'Text'))).not.toContain('none on this one');
  });

  it('after a failure: the message and Try again', () => {
    const els = draw({ error: 'Couldn’t share the recipe. Nothing was shared.' });
    expect(byId(els, 'share-sheet-error')!.props.children).toBe('Couldn’t share the recipe. Nothing was shared.');
    expect(byId(els, 'share-sheet-share')!.props.title).toBe('Try again');
  });

  it('a sheet on the phone, a centred dialog on the iPad', () => {
    expect(byId(draw(), 'share-sheet-dialog')).toBeUndefined();
    pad = true;
    const els = draw();
    expect(byId(els, 'share-sheet-dialog')).toBeDefined();
    expect(els.find((e) => e.type === 'BottomSheet')!.props.floating).toBe(true);
  });
});
