import { selectionProps } from '../../../theme/selection';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type HostInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { COMMENT_BODY_MAX, CommentInput, buildThreads, checkCommentEdit, commentCountLabel, countComments, withoutBlocked } from '@caltracker/shared';
import { ThreadView } from '@/components/community/comment-thread';
import { commentColors } from '@/theme/comment-colors';
import { PostItem, openPostMenu, useContentMenu, type PostContext } from '@/components/community/post-item';
import { ProfileCardSheet, type CardPerson } from '@/components/community/profile-card-sheet';
import { usePostMedia } from '@/components/community/use-post-media';
import { ErrorText, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { opensInCard } from '@/lib/post-gallery';
import { useRevealOnFocus } from '@/components/ui/screen';
import { addComment, deleteComment, editComment, loadComments, loadPost, type FeedComment, type FeedPost } from '@/lib/community-api';
import { useLive } from '@/lib/community-live';
import { composerDirection } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { useCommunity } from '@/lib/use-community';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { palette, pressedOpacity, smallPrimary, white } from '@/theme/theme';
import { iconButtonStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import type { ShownError } from '@/lib/error-shown';

/**
 * Scrolls the comment being replied to or edited (its ref) into view when that starts. The keyboard would otherwise
 * push the list up and leave it off-screen; Screen scrolls it again once the keyboard is fully shown.
 */
function RevealWhen({ target, keyId }: { target: React.RefObject<HostInstance | null>; keyId: string | null }) {
  const reveal = useRevealOnFocus();
  useEffect(() => {
    if (!keyId) return;
    const t = setTimeout(() => reveal(target), 80);
    return () => clearTimeout(t);
  }, [keyId, reveal, target]);
  return null;
}

/** One post with its reactions and comments, and a comment box pinned at the bottom. */
export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { text, space, radius, caret, scheme } = useTheme();
  const colors = commentColors(scheme);
  const { session } = useSession();
  const me = session?.user.id ?? '';
  const units = useUnits() ?? 'lb';
  const { community, coaches, blocked, setBlocked, reported, hideReported } = useCommunity();
  const [post, setPost] = useState<FeedPost | null | undefined>(undefined);
  const [cardFor, setCardFor] = useState<CardPerson | null>(null);
  // Set once this page has gone back, so a follow-up Block (after Report) doesn't pop a second screen.
  const left = useRef(false);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [error, setError] = useState<ShownError | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  // The box as it is now, for a send or save that ends later: it must not clear words typed meanwhile.
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);
  // The comment being edited (its words as they are now), and the new-comment words and reply set aside while editing.
  const [editing, setEditing] = useState<{ id: string; original: string; aside: string; reply: { id: string; name: string } | null } | null>(null);
  // The comment being answered (a reply goes under its top-level comment), and the words the reply starts with ("@Name ").
  const [replyingTo, setReplyingTo] = useState<{ id: string; name: string } | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const revealRef = useRef<HostInstance>(null);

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
  const threads = useMemo(() => buildThreads(visibleComments), [visibleComments]);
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
        onOpenProfile: setCardFor,
      }
    : null;
  // Hooks come before any early return.
  const fallbackCtx: PostContext = { me, workspaceId: '', coaches, blocked, units, now, onChanged: () => undefined, onBlocked: () => undefined };
  const menu = useContentMenu(ctx ?? fallbackCtx);
  // A deleted post leaves the page.
  const postMenu = useContentMenu({ ...(ctx ?? fallbackCtx), onChanged: () => (router.canGoBack() ? router.back() : router.replace('/community')) });
  const showPost = post && ctx && !blocked.has(post.authorId) && !reported.has(post.id);

  const startReply = (c: FeedComment) => {
    if (editing) {
      setDraft(editing.aside);
      setEditing(null);
    }
    setError(null);
    // The database files a reply to a reply under its top-level comment and records who was answered.
    setReplyingTo({ id: c.id, name: c.authorName });
    setTimeout(() => inputRef.current?.focus(), 50);
  };
  const stopReply = () => {
    setReplyingTo(null);
    setError(null);
  };

  const startEdit = (c: FeedComment) => {
    setReplyingTo(null);
    setError(null);
    setEditing((prev) => ({ id: c.id, original: c.body, aside: prev ? prev.aside : draft, reply: prev ? prev.reply : replyingTo }));
    setDraft(c.body);
  };
  const stopEdit = () => {
    setDraft(editing?.aside ?? '');
    setReplyingTo(editing?.reply ?? null);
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
        // Still the words that were saved: back to what was set aside. Otherwise the box is left as it is.
        if (latest.current === draft) {
          setDraft(editing.aside);
          setReplyingTo(editing.reply);
          setEditing(null);
        } else {
          setEditing((prev) => (prev?.id === editing.id ? { ...prev, original: edit.body } : prev));
        }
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
      await addComment(id, parsed.data, replyingTo?.id);
      if (latest.current === draft) {
        setDraft('');
        setReplyingTo((prev) => (prev === replyingTo ? null : prev));
      }
      // An edit opened meanwhile set the sent words aside: they are posted, so they do not come back.
      setEditing((prev) => (prev && prev.aside === draft ? { ...prev, aside: '', reply: null } : prev));
      await load();
    } catch {
      setError({ code: 'comment_save_failed' });
    } finally {
      setSending(false);
    }
  };

  const large = useLargeText();
  const sendIsOff = sending || (editing ? edit.status !== 'ok' : !draft.trim());
  const moreButton = iconButtonStyle(scheme);
  const footer = post ? (
    <View style={{ gap: space[1] }}>
      {replyingTo ? (
        <View style={[styles.row, styles.replyBar, { backgroundColor: colors.highlight, borderColor: palette.divider, paddingLeft: space[4] }]} testID="reply-bar">
          <Text style={[text('caption'), styles.flex, { color: palette.text2 }]}>
            Replying to <Text style={{ color: palette.ink, fontFamily: fontFamilyFor('sans', 800) }}>{replyingTo.name}</Text>
          </Text>
          <Pressable testID="reply-cancel" accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={stopReply} style={({ pressed }) => [styles.replyCancel, pressed && { opacity: pressedOpacity }]}>
            <Text style={[text('sectionHeading'), { fontSize: 18 }]}>✕</Text>
          </Pressable>
        </View>
      ) : null}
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
      <View style={[styles.row, { gap: space[2], flexDirection: composerDirection(large) }, large && styles.stretch]}>
        <TextInput
          selectionColor={caret}
          {...selectionProps}
          ref={inputRef}
          testID="comment-input"
          accessibilityLabel={editing ? 'Edit your comment' : replyingTo ? `Reply to ${replyingTo.name}` : 'Write a comment'}
          autoFocus={Boolean(editing)}
          placeholder={replyingTo ? 'Add a reply…' : 'Write a comment…'}
          placeholderTextColor={palette.text2}
          multiline
          maxLength={COMMENT_BODY_MAX}
          value={draft}
          onChangeText={(t) => {
            setDraft(t);
            // "Write something" goes as soon as there is something.
            if ((error?.code === 'comment_empty' || error?.code === 'comment_unchanged') && t.trim()) setError(null);
          }}
          style={[text('body'), styles.input, large && styles.inputStacked, { borderRadius: radius.pill, paddingHorizontal: space[3.5], paddingVertical: space[2.5] }]}
        />
        <Pressable
          testID="comment-send"
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Save comment' : replyingTo ? 'Post reply' : 'Post comment'}
          accessibilityHint={editing && edit.status === 'unchanged' ? 'No changes yet' : undefined}
          accessibilityState={{ disabled: sending || (editing ? edit.status === 'empty' : !draft.trim()), busy: sending }}
          disabled={sending || (editing ? edit.status === 'empty' : !draft.trim())}
          onPress={() => void send()}
          style={({ pressed }) => [
            styles.send,
            large && styles.sendStacked,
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
        {showPost && !opensInCard(post) ? (
          <Pressable
            testID="post-menu"
            accessibilityRole="button"
            accessibilityLabel={`More options for ${post.authorName}’s post`}
            onPress={() => openPostMenu(postMenu, post)}
            hitSlop={moreButton.hitSlop}
            style={({ pressed }) => [moreButton.box, styles.moreGrow, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={text('sectionHeading')} maxFontSizeMultiplier={1.3}>•••</Text>
          </Pressable>
        ) : null}
      </View>
      {post === undefined ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
      {post === null ? <Text style={text('sectionHeading')}>This post isn’t available any more.</Text> : null}
      {showPost ? (
        <PostItem post={post} ctx={ctx} variant="detail" avatarUrl={media.avatarUrl(post)} photoUrls={media.photos} fullUrls={media.fullUrl}
          onOpenComments={() => inputRef.current?.focus()} onMenu={() => openPostMenu(postMenu, post)} />
      ) : null}

      {post ? (
        <View style={{ gap: space[3] }}>
          <Text style={[text('caption'), styles.eyebrow]} accessibilityRole="header">
            {visibleComments.length === 0 ? 'Comments' : commentCountLabel(countComments(visibleComments))}
          </Text>
          {visibleComments.length === 0 ? <Text style={text('caption')}>No comments yet</Text> : null}
          {threads.map((t) => (
            <ThreadView
              key={t.comment.id}
              thread={t}
              expanded={expanded.has(t.comment.id)}
              onExpand={() => setExpanded((prev) => new Set([...prev, t.comment.id]))}
              me={me}
              now={now}
              postAuthorId={post.authorId}
              coaches={coaches}
              avatarOf={media.avatarOf}
              editingId={editing?.id ?? null}
              replyingToId={replyingTo?.id ?? null}
              revealRef={revealRef}
              onChanged={() => void load()}
              onReply={startReply}
              onOpenProfile={setCardFor}
              onMenu={(c) =>
                menu.open({
                  kind: 'comment',
                  id: c.id,
                  authorId: c.authorId,
                  authorName: c.authorName,
                  onEdit: () => startEdit(c),
                  onDelete: async () => {
                    if (editing?.id === c.id) stopEdit();
                    if (replyingTo?.id === c.id) setReplyingTo(null);
                    setEditing((prev) => (prev?.reply?.id === c.id ? { ...prev, reply: null } : prev));
                    await deleteComment(c.id);
                  },
                })
              }
            />
          ))}
        </View>
      ) : null}
      <RevealWhen target={revealRef} keyId={replyingTo?.id ?? editing?.id ?? null} />
      {menu.element}
      {postMenu.element}
      {community ? <ProfileCardSheet person={cardFor} communityId={community.id} me={me} onClose={() => setCardFor(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
  title: { fontSize: 18, fontFamily: fontFamilyFor('sans', 800) },
  eyebrow: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 0.6 },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start' },
  bubble: { backgroundColor: palette.surface, borderTopLeftRadius: 4, borderTopRightRadius: 16, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  // A full 44 pt target; the negative margins keep the bubble as tight as the mockup draws it.
  // The orange "now editing" ring (the bar above the box says it in words too).
  editingRing: { borderWidth: 2, borderColor: smallPrimary },
  editLabel: { fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  editBar: { minHeight: 44 },
  // The ••• grows with the text size instead of clipping inside a fixed circle.
  stretch: { alignItems: 'stretch' },
  sendStacked: { alignSelf: 'stretch', alignItems: 'center' },
  moreGrow: { width: undefined, height: undefined, minWidth: 44, minHeight: 44, paddingHorizontal: 8 },
  replyBar: { minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth },
  replyCancel: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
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
  // Stacked composer (fontScale >= 1.5): flex:1 would collapse the input in an auto-height footer.
  inputStacked: { flex: 0, alignSelf: 'stretch' },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1.5, borderColor: palette.line, color: palette.ink, textAlignVertical: 'center' },
});
