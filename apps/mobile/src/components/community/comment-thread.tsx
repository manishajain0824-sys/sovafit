import { useRef, useState, type RefObject } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View, type HostInstance, type LayoutChangeEvent, type TextLayoutEvent } from 'react-native';
import { CLAMP_LINES, MORE_LABEL, clampLines, commentTimeLabel, mentionRuns, postAge, replyCountLabel, seeMoreRepliesLabel, splitLinks, type LaidOutLine, type Thread } from '@caltracker/shared';
import { CoachBadge, ProfileTap } from '@/components/community/post-item';
import type { CardPerson } from '@/components/community/profile-card-sheet';
import { useReactions } from '@/components/community/reactions';
import { commentColors, tintFor } from '@/theme/comment-colors';
import type { FeedComment } from '@/lib/community-api';
import { initials } from '@/lib/workouts';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { wrapWhenLarge } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { useTheme } from '@/theme/use-theme';

const SANS_500 = fontFamilyFor('sans', 500);
const SANS_700 = fontFamilyFor('sans', 700);
const SANS_800 = fontFamilyFor('sans', 800);

/** Bodies shorter than this can't reach 4 lines on any phone, so they are never measured. */
const MEASURE_FROM = 120;

type Common = {
  me: string;
  now: number;
  postAuthorId: string;
  coaches: ReadonlySet<string>;
  avatarOf: (path: string | null) => string | null;
  /** The comment being edited (ringed) and the comment being replied to (highlighted). */
  editingId: string | null;
  replyingToId: string | null;
  /** Attached to the comment being replied to or edited, so the screen can scroll it into view above the composer. */
  revealRef: RefObject<HostInstance | null>;
  onChanged: () => void;
  onReply: (c: FeedComment) => void;
  onMenu: (c: FeedComment) => void;
  /** Tap a photo or initials: open that member's profile card. */
  onOpenProfile?: ((person: CardPerson) => void) | undefined;
};

/** One comment with its replies: a thread line and elbow join the replies to their comment's avatar. */
export function ThreadView({ thread, expanded, onExpand, ...common }: { thread: Thread<FeedComment>; expanded: boolean; onExpand: () => void } & Common) {
  const { scheme } = useTheme();
  const colors = commentColors(scheme);
  const { comment, replies, shownReplies, olderCount } = thread;
  const [tail, setTail] = useState<{ list: number | null; last: number | null }>({ list: null, last: null });
  const shown = expanded ? replies : shownReplies;
  const hidden = expanded ? 0 : olderCount;
  const has = replies.length > 0;
  // The line runs from under the avatar to the middle of the last reply's avatar (14 = half of its 28).
  const measured = tail.list !== null && tail.last !== null;
  const end = (tail.list ?? 0) + (tail.last ?? 0) + 14;
  return (
    <View style={styles.thread} testID={`comment-${comment.id}`}>
      {has && measured ? (
        <View pointerEvents="none" style={[styles.lineBox, { height: end - 42 }]}>
          <View style={[styles.lineV, { backgroundColor: colors.line }]} />
          <View style={[styles.elbow, { borderColor: colors.line }]} />
        </View>
      ) : null}
      <CommentRow c={comment} replyCount={replies.length} avatar={36} {...common} />
      {has ? (
        <View style={styles.replies} onLayout={(e: LayoutChangeEvent) => setTail((t) => ({ ...t, list: e.nativeEvent.layout.y }))}>
          {hidden > 0 ? (
            <Pressable
              testID={`see-more-replies-${comment.id}`}
              accessibilityRole="button"
              onPress={onExpand}
              hitSlop={{ top: 8, bottom: 8 }}
              style={({ pressed }) => [styles.seeMore, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[styles.seeMoreText, { color: palette.text2 }]}>{seeMoreRepliesLabel(hidden)}</Text>
            </Pressable>
          ) : null}
          {shown.map((r, i) => (
            <View key={r.id} onLayout={i === shown.length - 1 ? (e) => setTail((t) => ({ ...t, last: e.nativeEvent.layout.y })) : undefined} style={i === shown.length - 1 ? null : styles.replyGap}>
              <CommentRow c={r} replyCount={0} avatar={28} {...common} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CommentRow({ c, replyCount, avatar, ...p }: { c: FeedComment; replyCount: number; avatar: number } & Common) {
  const { scheme } = useTheme();
  const colors = commentColors(scheme);
  const highlighted = p.replyingToId === c.id;
  const editing = p.editingId === c.id;
  const box = useRef<HostInstance>(null);
  const reactions = useReactions({ target: { commentId: c.id }, rows: c.reactions, me: p.me, onChanged: p.onChanged, avoidRef: box });
  const [open, setOpen] = useState(false);
  const stub = c.deletedAt !== null;
  const large = useLargeText();

  if (stub) {
    return (
      <View style={styles.row}>
        <View style={[styles.avatar, { width: avatar, height: avatar, borderRadius: avatar / 2, backgroundColor: colors.pill }]} />
        <View style={styles.col}>
          <Text style={[styles.stub, { color: palette.text2 }]} testID="comment-deleted">
            Comment deleted
          </Text>
        </View>
      </View>
    );
  }

  const mentionName = c.mentionName;
  const age = commentTimeLabel(postAge(c.createdAt, p.now), c.editedAt);
  const main = (
    <>
      <View style={[styles.head, wrapWhenLarge(large)]}>
        <Text style={[styles.name, { color: palette.ink, flexShrink: 1 }]}>
          {c.authorName}
        </Text>
        {c.authorId === p.postAuthorId ? (
          <View style={[styles.pill, { backgroundColor: colors.pill }]} testID="author-pill">
            <Text style={[styles.pillText, { color: colors.pillText }]}>Author</Text>
          </View>
        ) : null}
        {p.coaches.has(c.authorId) ? <CoachBadge /> : null}
        <Text style={[styles.caption, { color: palette.text2 }]}>· {age}</Text>
        <View style={styles.spacer} />
        <Pressable
          testID="comment-menu"
          accessibilityRole="button"
          accessibilityLabel={`More options for ${c.authorName}’s comment`}
          onPress={() => p.onMenu(c)}
          style={({ pressed }) => [styles.dots, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[styles.dotsText, { color: colors.dots }]}>•••</Text>
        </Pressable>
      </View>
      <ClampedBody body={c.body} mentionName={mentionName} expanded={open} onExpand={() => setOpen(true)} />
      <View style={[styles.actions, wrapWhenLarge(large)]}>
        {reactions.inline}
        <Pressable
          testID={`comment-reply-${c.id}`}
          accessibilityRole="button"
          accessibilityLabel={`Reply to ${c.authorName}`}
          onPress={() => p.onReply(c)}
          hitSlop={{ top: 8, bottom: 8 }}
          style={({ pressed }) => [styles.reply, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[styles.actionText, { color: palette.text2 }]}>Reply</Text>
        </Pressable>
        {replyCount > 0 ? <Text style={[styles.actionText, styles.count, { color: palette.text2 }]}>· {replyCountLabel(replyCount)}</Text> : null}
      </View>
    </>
  );
  return (
    <View style={styles.row}>
      <ProfileTap
        name={c.authorName}
        onPress={p.onOpenProfile && !c.deletedAt ? () => p.onOpenProfile?.({ id: c.authorId, name: c.authorName, avatarUrl: p.avatarOf(c.authorAvatarPath) }) : undefined}
      >
        <Avatar name={c.authorName} userId={c.authorId} url={p.avatarOf(c.authorAvatarPath)} size={avatar} />
      </ProfileTap>
      <View ref={highlighted || editing ? p.revealRef : undefined} collapsable={false} style={styles.col} testID={editing ? 'comment-editing' : undefined}>
        <View ref={box} collapsable={false}>
        {highlighted || editing ? (
          <View style={[styles.hl, { backgroundColor: colors.highlight, borderColor: editing ? palette.brand : colors.mineEdge }]}>{main}</View>
        ) : (
          main
        )}
        </View>
      </View>
    </View>
  );
}

/** A photo, or the person's initials on their own tint (the same colour for them everywhere). */
export function Avatar({ name, userId, url, size }: { name: string; userId: string; url: string | null; size: number }) {
  const { scheme } = useTheme();
  const tint = tintFor(scheme, userId);
  const [failed, setFailed] = useState<string | null>(null);
  const photo = url !== null && failed !== url;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="comment-avatar"
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: photo ? palette.fill : tint.bg }]}
    >
      {photo ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} onError={() => setFailed(url)} accessible={false} />
      ) : (
        <Text maxFontSizeMultiplier={1} style={{ color: tint.fg, fontFamily: SANS_800, fontSize: size >= 36 ? 12 : 10 }}>
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

/**
 * The comment's words: at most 4 lines, cut on a whole word with "… more" (tap to read it all). A long text is laid
 * out once, unseen, to find where the 4th line ends (clampLines). "…" and the action row sit after it in the tree, so
 * their taps win over a tap on the text.
 */
function ClampedBody({ body, mentionName, expanded, onExpand }: { body: string; mentionName: string | null; expanded: boolean; onExpand: () => void }) {
  const { scheme } = useTheme();
  const colors = commentColors(scheme);
  const [lines, setLines] = useState<LaidOutLine[] | null>(null);
  const long = body.length >= MEASURE_FROM;
  const clipped = long && !expanded && lines ? clampLines(lines, CLAMP_LINES, MORE_LABEL) : null;
  const shown = clipped ?? body;
  const textStyle = [styles.body, { color: palette.ink }];
  const content = (
    <Text style={textStyle}>
      {runs(shown, mentionName, colors.accent)}
      {clipped !== null ? <Text style={{ color: palette.text2 }}>{MORE_LABEL}</Text> : null}
    </Text>
  );
  return (
    <View>
      {long && lines === null ? (
        // Unseen measuring copy: same width and type, no line limit.
        <Text
          style={[textStyle, styles.measure]}
          onTextLayout={(e: TextLayoutEvent) => setLines(e.nativeEvent.lines.map((l) => ({ text: l.text, width: l.width })))}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {body}
        </Text>
      ) : null}
      {clipped !== null ? (
        <Pressable testID="comment-more" accessibilityRole="button" accessibilityLabel="Read the whole comment" onPress={onExpand}>
          {content}
        </Pressable>
      ) : (
        content
      )}
    </View>
  );
}

/** Text runs: a leading @Name in bold copper, links underlined and tappable. */
function runs(text: string, mentionName: string | null, accent: string) {
  return mentionRuns(text, mentionName).map((r, i) =>
    r.mention ? (
      <Text key={i} style={{ fontFamily: SANS_800, color: accent }}>
        {r.text}
      </Text>
    ) : (
      splitLinks(r.text).map((s, j) =>
        s.kind === 'link' ? (
          <Text key={`${i}-${j}`} style={styles.link} accessibilityRole="link" onPress={() => void Linking.openURL(s.href)}>
            {s.text}
          </Text>
        ) : (
          <Text key={`${i}-${j}`}>{s.text}</Text>
        ),
      )
    ),
  );
}

const styles = StyleSheet.create({
  thread: { position: 'relative', marginBottom: 16 },
  lineBox: { position: 'absolute', left: 17, top: 42, width: 28 },
  lineV: { position: 'absolute', left: 0, top: 0, bottom: 12, width: 2 },
  elbow: { position: 'absolute', left: 0, bottom: 0, width: 26, height: 14, borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 14 },
  replies: { marginTop: 20, marginLeft: 46 },
  replyGap: { marginBottom: 14 },
  seeMore: { minHeight: 28, justifyContent: 'center', marginTop: -2, marginBottom: 12 },
  seeMoreText: { fontFamily: SANS_700, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  col: { flex: 1, minWidth: 0 },
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 20 },
  name: { fontFamily: SANS_800, fontSize: 15, lineHeight: 18 },
  caption: { fontFamily: SANS_500, fontSize: 12 },
  spacer: { flex: 1 },
  pill: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4 },
  pillText: { fontFamily: SANS_700, fontSize: 11, lineHeight: 11, letterSpacing: 0.2 },
  // A 44 x 44 target drawn small: the negative margins keep the row as tight as the mock-up. zIndex: its taps win over the text under it.
  dots: { width: 44, height: 44, marginVertical: -12, marginRight: -14, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  dotsText: { fontFamily: SANS_800, fontSize: 9, letterSpacing: 0.5 },
  body: { fontFamily: SANS_500, fontSize: 16, lineHeight: 22, marginTop: 3 },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  link: { textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', alignItems: 'center', minHeight: 28, marginTop: 4, gap: 6, zIndex: 2 },
  reply: { minHeight: 28, justifyContent: 'center', paddingHorizontal: 8 },
  actionText: { fontFamily: SANS_700, fontSize: 13 },
  count: { fontFamily: SANS_500, marginLeft: -8 },
  hl: { marginVertical: -6, marginHorizontal: -8, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 14, borderWidth: 1.5 },
  stub: { fontFamily: SANS_500, fontSize: 15, fontStyle: 'italic', paddingVertical: 8 },
});
