import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags, and the parts it draws are empty.
const set = vi.fn();
const alert = vi.fn();
vi.mock('react', async (original) => ({ ...(await original<object>()), useState: (v: unknown) => [v, set] }));
vi.mock('react-native', () => ({
  Alert: { alert: (...a: unknown[]) => void alert(...a) },
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75 }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), radius: {}, space: {}, scheme: 'light' }) }));
vi.mock('@/lib/community-api', () => ({ PREVIEW_COMMENTS: 2 }));
vi.mock('@/lib/shared-recipes-api', () => ({ reportSharedRecipe: () => Promise.resolve() }));
vi.mock('@/lib/shared-recipes-logic', () => ({ REPORTED_RECIPE: 'hidden' }));
vi.mock('@/components/coach-avatar', () => ({ CoachAvatar: 'CoachAvatar' }));
vi.mock('@/components/photo/sharp-photo', () => ({ SharpPhoto: 'SharpPhoto' }));
vi.mock('@/components/ui/painter-community', () => ({ postCardStyle: () => ({}) }));
vi.mock('@/lib/post-gallery', () => import('../../lib/post-gallery'));
vi.mock('@/lib/recipe-share-logic', () => import('../../lib/recipe-share-logic'));
vi.mock('@/lib/photo-carousel', () => import('../../lib/photo-carousel'));
vi.mock('./icons', () => ({ PinIcon: 'PinIcon' }));
vi.mock('./photo-carousel', () => ({ PhotoCarousel: 'PhotoCarousel' }));
vi.mock('./parts', () => ({ CardView: 'CardView', LinkedText: 'LinkedText', WorkoutGallery: 'WorkoutGallery', cardFill: () => undefined }));
vi.mock('./sheets', () => ({ ChoiceSheet: 'ChoiceSheet', PhotoViewer: 'PhotoViewer' }));
const row = vi.fn();
vi.mock('./reactions', () => ({ useReactions: () => ({ row }) }));

// Not hooks here: React's useState is mocked, so they are called as functions.
const { PostItem, openPostMenu, useContentMenu: contentMenu } = await import('./post-item');

type Props = Parameters<typeof PostItem>[0];
type El = { type: unknown; props: { testID?: string; disabled?: boolean; onPress?: () => void; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

const open = () => undefined;
const post = { id: 'p1', authorId: 'a', authorName: 'Ana', body: '', createdAt: '2026-12-20T10:00:00Z', reactions: [], recentComments: [], commentCount: 0, images: [], card: { kind: 'workout' } } as unknown as Props['post'];
const ctx = { me: 'me', coaches: new Set(), blocked: new Set(), now: new Date('2026-12-24T10:00:00Z'), units: 'metric', onChanged: () => undefined } as unknown as Props['ctx'];
const card = (variant: Props['variant']) => {
  row.mockClear();
  const els = walk(PostItem({ post, ctx, variant, avatarUrl: null, photoUrls: {}, fullUrls: () => Promise.resolve(null), onOpenComments: open }));
  return els.find((e) => e.props.testID === 'post-p1')!;
};

describe('a shared workout post', () => {
  it('takes no touch on its own page, so its gallery can be swiped there', () => {
    const c = card('detail');
    expect(c.props.disabled).toBe(true);
    expect(c.props.onPress).toBeUndefined();
  });

  it('opens on a tap in the feed', () => {
    const c = card('feed');
    expect(c.props.disabled).toBe(false);
    expect(c.props.onPress).toBe(open);
  });

  it('tells the Comment chip whether it opens the post or goes to the write box', () => {
    card('detail');
    expect(row).toHaveBeenCalledWith({ count: 0, onOpen: open, toWriteBox: true });
    card('feed');
    expect(row).toHaveBeenCalledWith({ count: 0, onOpen: open, toWriteBox: false });
  });
});

describe('deleting a post (share-recipe drawings 19, 20)', () => {
  type Choice = { testID: string; label: string; detail?: string; onPress: () => void };
  const deleteChoice = (authorId: string, kind: 'recipe' | 'workout') => {
    set.mockClear();
    alert.mockClear();
    openPostMenu(contentMenu(ctx), { ...post, authorId, card: { kind } } as unknown as Props['post']);
    return (set.mock.calls[0][0] as { choices: Choice[] }).choices.find((c) => c.testID === 'menu-delete');
  };

  it('my recipe post says the recipe stays shared, in the menu and in the question', () => {
    const choice = deleteChoice('me', 'recipe')!;
    expect([choice.label, choice.detail]).toEqual(['Delete post', 'The recipe stays in Recipes › Shared']);
    choice.onPress();
    expect(alert.mock.calls[0].slice(0, 2)).toEqual(['Delete this post?', 'The recipe stays in Recipes › Shared.']);
  });

  it('any other post asks as before', () => {
    const choice = deleteChoice('me', 'workout')!;
    expect(choice.detail).toBeUndefined();
    choice.onPress();
    expect(alert.mock.calls[0].slice(0, 2)).toEqual(['Delete this post?', undefined]);
  });
});

describe('the menu on another member’s shared recipe', () => {
  it('offers to report the recipe or block them, never to delete it', () => {
    set.mockClear();
    const ctx = { me: 'me', workspaceId: 'w', coaches: new Set<string>(), onChanged: () => undefined, onBlocked: () => undefined };
    contentMenu(ctx).open({ kind: 'recipe', id: 's1', authorId: 'alex', authorName: 'Alex P.' });
    const sheet = set.mock.calls[0]?.[0] as { choices: { label: string }[] };
    expect(sheet.choices.map((c) => c.label)).toEqual(['Report recipe', 'Block Alex P.']);
  });
});
