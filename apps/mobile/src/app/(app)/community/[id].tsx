import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { COMMENT_BODY_MAX, CommentInput, checkCommentEdit, commentCountLabel, commentTimeLabel, postAge, withoutBlocked } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { LinkedText } from '@/components/community/parts';
import { CoachBadge, PostItem, openPostMenu, useContentMenu, type PostContext } from '@/components/community/post-item';
import { useReactions } from '@/components/community/reactions';
import { usePostMedia } from '@/components/community/use-post-media';
import { ErrorText, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { addComment, deleteComment, editComment, loadComments, loadPost, type FeedComment, type FeedPost } from '@/lib/community-api';
import { useLive } from '@/lib/community-live';
import { useCommunity } from '@/lib/use-community';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { palette, pressedOpacity, smallPrimary, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import type { ShownError } from '@/lib/error-shown';

/** One post with its reactions and comments, and a comment box pinned at the bottom. */
export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { text, space, radius, caret } = useTheme();
  const { session } = useSession();
  const me = session?.user.id ?? '';
  const units = useUnits() ?? 'lb';
  const { community, coaches, blocked, setBlocked, reported, hideReported } = useCommunity();
  const [post, setPost] = useState<FeedPost | null | undefined>(undefined);
  // Set once this page has gone back, so a follow-up Block (after Report) doesn't pop a second screen.
  const left = useRef(false);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [error, setError] = useState<ShownError | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  // The comment being edited (its words as they are now), and the new-comment words set aside while editing.
  const [editing, setEditing] = useState<{ id: string; original: string; aside: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([loadPost(id), loadComments(id)]);
      setPost(p);
      setComments(c);
      setError(null);
    } catch {
      setError({ code: 'post_load_failed' });
      setPost((prev) => prev ?? null);
    }
    setNow(Date.now());
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useLive(
    community
      ? [
          // Deletes arrive as an update of the community row.
          { table: 'communities', filter: `id=eq.${community.id}` },
          { table: 'community_comments', filter: `post_id=eq.${id}` },
          { table: 'community_reactions', filter: `post_id=eq.${id}` },
          { table: 'community_posts', filter: `id=eq.${id}` },
        ]
      : [],
    () => void load(),
  );

  const visibleComments = useMemo(() => withoutBlocked(comments, blocked), [comments, blocked]);
  const posts = useMemo(() => (post ? [post] : []), [post]);
  const commentAvatars = useMemo(() => visibleComments.map((c) => c.authorAvatarPath), [visibleComments]);
  const media = usePostMedia(posts, commentAvatars);
  const ctx: PostContext | null = community
    ? {
        me,
        workspaceId: community.workspaceId,
        coaches,
        blocked,
        units,
        now,
        onChanged: () => void load(),
        onBlocked: (uid) => {
          setBlocked(new Set([...blocked, uid]));
          if (post?.authorId === uid && !left.current && router.canGoBack()) {
            left.current = true;
            router.back();
          }
        },
        onReported: (postId) => {
          hideReported(postId);
          if (!left.current && router.canGoBack()) {
            left.current = true;
            router.back();
          }
        },
      }
    : null;
  // Hooks come before any early return.
  const fallbackCtx: PostContext = { me, workspaceId: '', coaches, blocked, units, now, onChanged: () => undefined, onBlocked: () => undefined };
  const menu = useContentMenu(ctx ?? fallbackCtx);
  // A deleted post leaves the page.
  const postMenu = useContentMenu({ ...(ctx ?? fallbackCtx), onChanged: () => (router.canGoBack() ? router.back() : router.replace('/community')) });
  const showPost = post && ctx && !blocked.has(post.authorId) && !reported.has(post.id);

  const startEdit = (c: FeedComment) => {
    setError(null);
    setEditing((prev) => ({ id: c.id, original: c.body, aside: prev ? prev.aside : draft }));
    setDraft(c.body);
  };
  const stopEdit = () => {
    setDraft(editing?.aside ?? '');
    setEditing(null);
    setError(null);
  };
  const edit = checkCommentEdit(editing?.original ?? '', draft, COMMENT_BODY_MAX);

  const send = async () => {
    if (editing) {
      if (edit.status === 'empty') return setError({ code: 'comment_empty', text: 'Write something' });
      if (edit.status === 'unchanged') return setError({ code: 'comment_unchanged' });
      if (edit.status !== 'ok') return setError({ code: 'comment_too_long' });
      setSending(true);
      setError(null);
      try {
        await editComment(editing.id, edit.body);
        setDraft(editing.aside);
        setEditing(null);
        await load();
      } catch (e) {
        setError({ code: 'comment_edit_failed', text: e instanceof Error ? e.message : undefined });
      } finally {
        setSending(false);
      }
      return;
    }
    const parsed = CommentInput.safeParse(draft);
    if (!parsed.success) {
      setError({ code: 'comment_empty', text: parsed.error.issues[0]?.message });
      return;
    }
    setSending(true);
    setError(null);
    try {
      await addComment(id, parsed.data);
      setDraft('');
      await load();
    } catch {
      setError({ code: 'comment_save_failed' });
    } finally {
      setSending(false);
    }
  };

  const sendIsOff = sending || (editing ? edit.status !== 'ok' : !draft.trim());
  const circle = [styles.circle, { borderRadius: radius.pill }];
  const footer = post ? (
    <View style={{ gap: space[1] }}>
      {editing ? (
        <View style={[styles.row, styles.editBar, { gap: space[2], paddingLeft: space[2] }]} testID="comment-edit-bar">
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M4 20h4L19 9l-4-4L4 16v4z" />
            <Path d="M14 6l4 4" />
          </Svg>
          <Text style={[text('caption'), styles.editLabel, styles.flex]} accessibilityRole="header">
            Editing comment
          </Text>
          <Pressable testID="comment-edit-cancel" accessibilityRole="button" onPress={stopEdit} style={({ pressed }) => [styles.editCancel, pressed && { opacity: pressedOpacity }]}>
            <Text style={[text('sectionHeading'), styles.underline]}>Cancel</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={[styles.row, { gap: space[2] }]}>
        <TextInput
          selectionColor={caret}
          testID="comment-input"
          accessibilityLabel={editing ? 'Edit your comment' : 'Write a comment'}
          autoFocus={Boolean(editing)}
          placeholder="Write a comment…"
          placeholderTextColor={palette.text2}
          multiline
          maxLength={COMMENT_BODY_MAX}
          value={draft}
          onChangeText={(t) => {
            setDraft(t);
            // "Write something" goes as soon as there is something.
            if ((error?.code === 'comment_empty' || error?.code === 'comment_unchanged') && t.trim()) setError(null);
          }}
          style={[text('body'), styles.input, { borderRadius: radius.pill, paddingHorizontal: space[3.5], paddingVertical: space[2.5] }]}
        />
        <Pressable
          testID="comment-send"
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Save comment' : 'Post comment'}
          accessibilityHint={editing && edit.status === 'unchanged' ? 'No changes yet' : undefined}
          accessibilityState={{ disabled: sending || (editing ? edit.status === 'empty' : !draft.trim()), busy: sending }}
          disabled={sending || (editing ? edit.status === 'empty' : !draft.trim())}
          onPress={() => void send()}
          style={({ pressed }) => [
            styles.send,
            { borderRadius: radius.pill, paddingHorizontal: space[4] },
            // Off: only the fill dims (a see-through layer below); the label keeps full strength (4.5 : 1 or more).
            sendIsOff && styles.sendOffBox,
            // Editing: Save stays at 50% (still pressable, saying why) until the words change.

            pressed && { opacity: pressedOpacity },
          ]}
        >
          {sendIsOff ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.sendFillOff, { borderRadius: radius.pill }]} /> : null}
          {sending ? <ActivityIndicator color={sendIsOff ? palette.text : palette.onPrimary} /> : <Text style={[text('sectionHeading'), sendIsOff ? styles.onOff : styles.onPrimary]}>{editing ? 'Save' : 'Post'}</Text>}
        </Pressable>
      </View>
      {/* Under the box it is about (Patterns board: errors sit under the field). */}
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
    </View>
  ) : undefined;

  return (
    <Screen footer={footer}>
      <View style={[styles.row, { gap: space[2.5] }]}>
        <BackButton testID="post-back" accessibilityLabel="Back to Community" fallback="/community" />
        <Text style={[text('sectionHeading'), styles.title, styles.flex]} accessibilityRole="header">
          Post
        </Text>
        {showPost ? (
          <Pressable
            testID="post-menu"
            accessibilityRole="button"
            accessibilityLabel={`More options for ${post.authorName}’s post`}
            onPress={() => openPostMenu(postMenu, post)}
            style={({ pressed }) => [circle, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={text('sectionHeading')}>•••</Text>
          </Pressable>
        ) : null}
      </View>
      {post === undefined ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
      {post === null ? <Text style={text('sectionHeading')}>This post isn’t available any more.</Text> : null}
      {showPost ? (
        <PostItem post={post} ctx={ctx} variant="detail" avatarUrl={media.avatarUrl(post)} photoUrls={media.photos} fullUrls={media.fullUrl} />
      ) : null}

      {post ? (
        <View style={{ gap: space[3] }}>
          <Text style={[text('caption'), styles.eyebrow]} accessibilityRole="header">
            {visibleComments.length === 0 ? 'Comments' : commentCountLabel(visibleComments.length)}
          </Text>
          {visibleComments.length === 0 ? <Text style={text('caption')}>No comments yet</Text> : null}
          {visibleComments.map((c) => (
            <CommentItem
              key={c.id}
              comment={c}
              me={me}
              isCoach={coaches.has(c.authorId)}
              avatarUrl={media.avatarOf(c.authorAvatarPath)}
              now={now}
              editing={editing?.id === c.id}
              onChanged={() => void load()}
              onMenu={() =>
                menu.open({
                  kind: 'comment',
                  id: c.id,
                  authorId: c.authorId,
                  authorName: c.authorName,
                  onEdit: () => startEdit(c),
                  onDelete: async () => {
                    if (editing?.id === c.id) stopEdit();
                    await deleteComment(c.id);
                  },
                })
              }
            />
          ))}
        </View>
      ) : null}
      {menu.element}
      {postMenu.element}
    </Screen>
  );
}

/** One comment as a bubble beside its author's photo: press and hold (or "+") to react. */
function CommentItem({
  comment: c,
  me,
  isCoach,
  avatarUrl,
  now,
  editing,
  onChanged,
  onMenu,
}: {
  comment: FeedComment;
  me: string;
  isCoach: boolean;
  avatarUrl: string | null;
  now: number;
  /** This is the comment being edited: ringed so you can see which one. */
  editing: boolean;
  onChanged: () => void;
  onMenu: () => void;
}) {
  const { text, space } = useTheme();
  const reactions = useReactions({ target: { commentId: c.id }, rows: c.reactions, me, onChanged });
  return (
    <View style={[styles.commentRow, { gap: space[2.5] }]} testID={`comment-${c.id}`}>
      <CoachAvatar name={c.authorName} url={avatarUrl} size={34} ring={2} self={c.authorId === me} />
      <View style={[styles.flex, { gap: space[1] }]}>
        <View style={[styles.bubble, { paddingVertical: space[2], paddingLeft: space[3], gap: 2 }, editing && styles.editingRing]} testID={editing ? 'comment-editing' : undefined}>
          <View style={styles.row}>
            <View style={[styles.row, styles.wrap, styles.flex, { gap: space[1] }]}>
              <Text style={text('sectionHeading')}>{c.authorName}</Text>
              {isCoach ? <CoachBadge /> : null}
              <Text style={text('caption')}>· {commentTimeLabel(postAge(c.createdAt, now), c.editedAt)}</Text>
            </View>
            <Pressable
              testID="comment-menu"
              accessibilityRole="button"
              accessibilityLabel={`More options for ${c.authorName}’s comment`}
              onPress={onMenu}
              style={({ pressed }) => [styles.menuButton, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={text('body')}>•••</Text>
            </Pressable>
          </View>
          <View style={{ paddingRight: space[3] }}>
            <LinkedText text={c.body} />
          </View>
        </View>
        {reactions.bar}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
  title: { fontSize: 18, fontFamily: fontFamilyFor('sans', 800) },
  eyebrow: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 0.6 },
  circle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start' },
  bubble: { backgroundColor: palette.surface, borderTopLeftRadius: 4, borderTopRightRadius: 16, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  // A full 44 pt target; the negative margins keep the bubble as tight as the mockup draws it.
  // The orange "now editing" ring (the bar above the box says it in words too).
  editingRing: { borderWidth: 2, borderColor: smallPrimary },
  editLabel: { fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  editBar: { minHeight: 44 },
  editCancel: { minHeight: 44, minWidth: 72, alignItems: 'center', justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
  menuButton: { minWidth: 44, minHeight: 44, marginVertical: -10, alignItems: 'center', justifyContent: 'center' },
  onInk: { color: white },
  // Main action: ink (lime is only for creating something).
  send: { minHeight: 44, justifyContent: 'center', backgroundColor: smallPrimary },
  onPrimary: { color: palette.onPrimary },

  // Off = a pale fill (the button colour at 35%) with the usual text colour, so the label stays readable.
  sendOffBox: { backgroundColor: 'transparent', overflow: 'hidden' },
  sendFillOff: { backgroundColor: smallPrimary, opacity: 0.35 },
  onOff: { color: palette.text },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1.5, borderColor: palette.line, color: palette.ink, textAlignVertical: 'center' },
});
