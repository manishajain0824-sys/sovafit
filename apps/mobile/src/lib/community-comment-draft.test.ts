import { beforeEach, describe, expect, it, vi } from 'vitest';

// The post page is mounted with the tiny hook runtime; its parts are plain tags, and its server calls are fakes.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const openMenu = vi.fn<(m: { onEdit: () => void }) => void>();
const addComment = vi.fn<(...a: unknown[]) => Promise<void>>();
const editComment = vi.fn<(...a: unknown[]) => Promise<void>>();
function comment(id: string) {
  return { id, parentId: null, authorId: 'me', authorName: `Name ${id}`, body: `Body ${id}`, mentionName: null, createdAt: '2026-12-20T10:00:00Z', editedAt: null, reactions: [], authorAvatarPath: null };
}
const post = { id: 'p1', authorId: 'a', authorName: 'Ana' };
vi.mock('@/lib/community-api', () => ({ addComment, editComment, deleteComment: vi.fn(), loadComments: () => Promise.resolve([comment('c1'), comment('c2')]), loadPost: () => Promise.resolve(post) }));
vi.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 'p1' }), useRouter: () => ({ canGoBack: () => true, back: () => undefined, replace: () => undefined }) }));
vi.mock('react-native', () => ({ ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text', TextInput: 'TextInput', View: 'View', StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} } }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('@/lib/use-focus-effect', async () => {
  const { hooks } = await import('./fake-hooks');
  return { useFocusEffect: (run: () => void) => hooks.useEffect(run, [run]) };
});
vi.mock('@/components/community/comment-thread', () => ({ ThreadView: 'ThreadView' }));
vi.mock('@/theme/comment-colors', () => ({ commentColors: () => ({}) }));
vi.mock('@/components/community/post-item', () => ({ PostItem: 'PostItem', openPostMenu: () => undefined, useContentMenu: () => ({ open: openMenu }) }));
vi.mock('@/components/community/profile-card-sheet', () => ({ ProfileCardSheet: 'ProfileCardSheet' }));
vi.mock('@/components/community/use-post-media', () => ({ usePostMedia: () => ({ photos: {}, avatarUrl: () => null }) }));
vi.mock('@/components/ui', () => ({ ErrorText: 'ErrorText', Screen: 'Screen' }));
vi.mock('@/components/ui/nav-buttons', () => ({ BackButton: 'BackButton' }));
vi.mock('@/lib/post-gallery', () => ({ opensInCard: () => false }));
vi.mock('@/components/ui/screen', () => ({ useRevealOnFocus: () => () => undefined }));
vi.mock('@/lib/community-live', () => ({ useLive: () => undefined }));
vi.mock('@/lib/large-text', () => ({ composerDirection: () => 'row' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => false }));
const community = { community: null, coaches: new Set(), blocked: new Set(), setBlocked: () => undefined, reported: new Set(), hideReported: () => undefined };
vi.mock('@/lib/use-community', () => ({ useCommunity: () => community }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: null }) }));
vi.mock('@/lib/use-units', () => ({ useUnits: () => 'kg' }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, smallPrimary: '', white: '' }));
vi.mock('@/components/ui/painter-style', () => ({ iconButtonStyle: () => ({ box: {} }) }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), radius: {}, space: {}, caret: '', scheme: 'light' }) }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));

const { mount } = await import('./fake-hooks');
const { default: PostScreen } = await import('../app/(app)/community/[id]');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    out.push(el);
    walk(el.props.children, out);
    walk(el.props.footer, out);
  }
  return out;
};
const flush = () => new Promise((r) => setTimeout(r, 0));
const pending = () => {
  let done!: () => void;
  const promise = new Promise<void>((r) => (done = r));
  return { promise, done };
};

async function open() {
  const view = mount(() => PostScreen());
  await flush();
  const all = () => walk(view.result());
  const byId = (id: string) => all().find((e) => e.props.testID === id);
  const thread = (id: string) => all().filter((e) => e.type === 'ThreadView').find((e) => (e.props.thread as { comment: { id: string } }).comment.id === id)!.props;
  return {
    text: () => byId('comment-input')!.props.value as string,
    target: () => byId('comment-input')!.props.accessibilityLabel as string,
    type: (t: string) => (byId('comment-input')!.props.onChangeText as (t: string) => void)(t),
    press: async (id: string) => {
      (byId(id)!.props.onPress as () => void)();
      await flush();
    },
    reply: (id: string) => (thread(id).onReply as (c: unknown) => void)(comment(id)),
    edit: (id: string) => {
      openMenu.mockClear();
      (thread(id).onMenu as (c: unknown) => void)(comment(id));
      openMenu.mock.calls[0][0].onEdit();
    },
  };
}

describe('post page: what I have typed is kept', () => {
  beforeEach(() => {
    addComment.mockReset().mockResolvedValue(undefined);
    editComment.mockReset().mockResolvedValue(undefined);
  });

  it('a sent comment empties the box', async () => {
    const page = await open();
    page.type('Nice');
    await page.press('comment-send');
    expect(addComment).toHaveBeenCalledWith('p1', 'Nice', undefined);
    expect(page.text()).toBe('');
  });

  it('words typed while a comment is sending stay', async () => {
    const send = pending();
    addComment.mockReturnValue(send.promise);
    const page = await open();
    page.type('Nice');
    await page.press('comment-send');
    page.type('And another');
    send.done();
    await flush();
    expect(page.text()).toBe('And another');
  });

  it('a reply chosen while a comment is sending stays chosen', async () => {
    const send = pending();
    addComment.mockReturnValue(send.promise);
    const page = await open();
    page.reply('c1');
    page.type('Nice');
    await page.press('comment-send');
    page.reply('c2');
    send.done();
    await flush();
    expect(page.target()).toBe('Reply to Name c2');
    expect(page.text()).toBe('');
  });

  it('choosing and cancelling Reply keep the words in the box', async () => {
    const page = await open();
    page.type('Half a thought');
    page.reply('c1');
    expect(page.text()).toBe('Half a thought');
    await page.press('reply-cancel');
    expect(page.text()).toBe('Half a thought');
    expect(page.target()).toBe('Write a comment');
  });

  it.each(['cancelled', 'saved'])('a %s edit brings back the reply I was writing', async (end) => {
    const page = await open();
    page.reply('c1');
    page.type('My reply');
    page.edit('c2');
    expect(page.text()).toBe('Body c2');
    if (end === 'saved') {
      page.type('Better');
      await page.press('comment-send');
    } else {
      await page.press('comment-edit-cancel');
    }
    expect(page.text()).toBe('My reply');
    expect(page.target()).toBe('Reply to Name c1');
  });

  it('a reply chosen while an edit is saving keeps the words set aside', async () => {
    const save = pending();
    editComment.mockReturnValue(save.promise);
    const page = await open();
    page.type('Set aside');
    page.edit('c2');
    page.type('Better');
    await page.press('comment-send');
    page.reply('c1');
    page.type('Set aside, and more');
    save.done();
    await flush();
    expect(page.text()).toBe('Set aside, and more');
    expect(page.target()).toBe('Reply to Name c1');
  });

  it('words already posted do not come back after an edit opened while they were sending', async () => {
    const send = pending();
    addComment.mockReturnValue(send.promise);
    const page = await open();
    page.type('Nice');
    await page.press('comment-send');
    page.edit('c2');
    send.done();
    await flush();
    await page.press('comment-edit-cancel');
    expect(page.text()).toBe('');
  });
});
