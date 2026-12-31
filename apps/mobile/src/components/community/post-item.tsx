import { reportSharedRecipe } from '@/lib/shared-recipes-api';
import { REPORTED_RECIPE } from '@/lib/shared-recipes-logic';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  canBlock,
  canDelete,
  canReport,
  canEditComment,
  commentPreview,
  photoDisplaySize,
  pinnedByLabel,
  postAge,
  viewAllCommentsLabel,
  type Units,
} from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { SharpPhoto } from '@/components/photo/sharp-photo';
import { PREVIEW_COMMENTS, block, deletePost, report, type FeedPost, type PreviewComment } from '@/lib/community-api';
import { palette, pressedOpacity } from '@/theme/theme';
import { postCardStyle } from '@/components/ui/painter-community';
import { useTheme } from '@/theme/use-theme';
import { PinIcon } from './icons';
import { opensInCard } from '@/lib/post-gallery';
import { galleryIsCarousel } from '@/lib/photo-carousel';
import { PhotoCarousel } from './photo-carousel';
import { CardView, LinkedText, WorkoutGallery, cardFill } from './parts';
import { POST_KEEPS_RECIPE } from '@/lib/recipe-share-logic';
import { useReactions } from './reactions';
import { ChoiceSheet, PhotoViewer, type Choice } from './sheets';
import type { CardPerson } from './profile-card-sheet';
import { fontFamilyFor } from '@/theme/fonts';

export type PostContext = {
  me: string;
  workspaceId: string;
  coaches: Set<string>;
  /** People I blocked: their comments stay out of the preview. */
  blocked: ReadonlySet<string>;
  units: Units;
  now: number;
  /** Something changed on the server: reload. */
  onChanged: () => void;
  /** I blocked someone: hide them at once. */
  onBlocked: (userId: string) => void;
  /** I reported a post: hide it from me at once. */
  onReported?: (postId: string) => void;
  /** Tap a photo or initials: open that member's profile card. */
  onOpenProfile?: (person: CardPerson) => void;
};

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');

/** The "…" menu, the report reasons and the block confirmation, shared by posts and comments. */
export function useContentMenu(ctx: Pick<PostContext, 'me' | 'workspaceId' | 'coaches' | 'onChanged' | 'onBlocked' | 'onReported'>) {
  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] } | null>(null);

  const askBlock = (authorId: string, authorName: string) =>
    Alert.alert(`Block ${authorName}?`, 'You won’t see their posts, comments or reactions. They won’t be told.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () =>
          void block(ctx.workspaceId, authorId)
            .then(() => ctx.onBlocked(authorId))
            .catch((e: unknown) => Alert.alert(errorText(e))),
      },
    ]);

  const askReport = (target: { postId?: string; commentId?: string; shareId?: string }, authorId: string, authorName: string) =>
    setSheet({
      title: 'Why are you reporting this?',
      choices: REPORT_REASONS.map((reason) => ({
        label: REPORT_REASON_LABELS[reason],
        testID: `report-reason-${reason}`,
        onPress: () =>
          void (target.shareId ? reportSharedRecipe(target.shareId, reason) : report(target, reason))
            .then(() => {
              const hidden = target.shareId ?? target.postId;
              if (hidden) ctx.onReported?.(hidden);
              const mayBlock = canBlock({ userId: ctx.me, isCoach: false }, { id: authorId, isCoach: ctx.coaches.has(authorId) });
              Alert.alert(
                'Thanks for telling us',
                target.shareId ? REPORTED_RECIPE : target.postId ? 'Your coach will take a look. We’ve hidden the post for you.' : 'Your coach will take a look.',
                mayBlock
                  ? [
                      { text: 'OK', style: 'cancel' },
                      { text: `Block ${authorName}`, style: 'destructive', onPress: () => askBlock(authorId, authorName) },
                    ]
                  : [{ text: 'OK' }],
              );
            })
            .catch((e: unknown) => Alert.alert(errorText(e))),
      })),
    });

  const open = (opts: { kind: 'post' | 'comment' | 'recipe'; id: string; authorId: string; authorName: string; onDelete?: () => Promise<void>; onEdit?: () => void; keepsRecipe?: boolean }) => {
    const viewer = { userId: ctx.me, isCoach: ctx.coaches.has(ctx.me) };
    const choices: Choice[] = [];
    if (canReport(viewer, opts.authorId)) {
      choices.push({
        label: `Report ${opts.kind}`,
        testID: `menu-report`,
        icon: 'flag',
        onPress: () => askReport(opts.kind === 'post' ? { postId: opts.id } : opts.kind === 'recipe' ? { shareId: opts.id } : { commentId: opts.id }, opts.authorId, opts.authorName),
      });
    }
    if (canBlock(viewer, { id: opts.authorId, isCoach: ctx.coaches.has(opts.authorId) })) {
      choices.push({ label: `Block ${opts.authorName}`, testID: 'menu-block', icon: 'block', destructive: true, onPress: () => askBlock(opts.authorId, opts.authorName) });
    }
    // Comments only, and only your own: the coach can delete a client's words but never rewrite them.
    if (opts.kind === 'comment' && opts.onEdit && canEditComment(viewer, opts.authorId)) {
      choices.push({ label: 'Edit comment', testID: 'menu-edit', icon: 'pencil', onPress: opts.onEdit });
    }
    const remove = opts.onDelete;
    if (remove && canDelete(viewer, opts.authorId)) {
      // My own recipe post: deleting it leaves the recipe shared.
      const kept = opts.keepsRecipe && opts.authorId === ctx.me ? POST_KEEPS_RECIPE : undefined;
      choices.push({
        label: `Delete ${opts.kind}`,
        testID: 'menu-delete',
        icon: 'bin',
        destructive: true,
        ...(kept ? { detail: kept } : {}),
        onPress: () =>
          Alert.alert(`Delete this ${opts.kind}?`, kept ? `${kept}.` : undefined, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => void remove().then(ctx.onChanged).catch((e: unknown) => Alert.alert(errorText(e))) },
          ]),
      });
    }
    setSheet({ title: '', choices });
  };

  const element = <ChoiceSheet title={sheet?.title ?? null} choices={sheet?.choices ?? []} onClose={() => setSheet(null)} />;
  return { open, element };
}

/** The black "Coach" label next to a coach's name. */
export function CoachBadge({ maxScale }: { maxScale?: number } = {}) {
  const { text, radius } = useTheme();
  return (
    <View style={[styles.coachBadge, { borderRadius: radius.pill }]} testID="coach-badge">
      <Text style={[text('caption'), styles.coachBadgeText]} maxFontSizeMultiplier={maxScale}>Coach</Text>
    </View>
  );
}

/** The "Admin" label of a group's admin (everyone in the group sees it): same look as the coach's. */
export function AdminBadge({ maxScale }: { maxScale?: number } = {}) {
  const { text, radius } = useTheme();
  return (
    <View style={[styles.coachBadge, { borderRadius: radius.pill }]} testID="admin-badge">
      <Text style={[text('caption'), styles.coachBadgeText]} maxFontSizeMultiplier={maxScale}>Admin</Text>
    </View>
  );
}

/** A photo or initials that opens the member's profile card; just the avatar when there is no card to open. */
export function ProfileTap({ name, onPress, children }: { name: string; onPress?: (() => void) | undefined; children: ReactNode }) {
  if (!onPress) return <>{children}</>;
  return (
    <Pressable
      testID="open-profile-card"
      accessibilityRole="button"
      accessibilityLabel={`${name}’s profile card`}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => pressed && { opacity: pressedOpacity }}
    >
      {children}
    </Pressable>
  );
}

/** Name (with the Coach label) and age, beside the avatar. */
function AuthorRow({ name, isCoach, age, avatarUrl, size, menu, self = false, onOpenProfile }: { name: string; isCoach: boolean; age: string; avatarUrl: string | null; size: number; menu?: ReactNode; self?: boolean; onOpenProfile?: (() => void) | undefined }) {
  const { text, space } = useTheme();
  return (
    <View style={[styles.row, { gap: space[2.5] }]}>
      <ProfileTap name={name} onPress={onOpenProfile}>
        <CoachAvatar name={name} url={avatarUrl} size={size} ring={2} self={self} />
      </ProfileTap>
      <View style={styles.flex} accessible accessibilityLabel={`${name}${isCoach ? ', coach' : ''}, ${age}`}>
        <View style={[styles.row, styles.wrap, { gap: space[1] }]}>
          <Text style={text('sectionHeading')}>{name}</Text>
          {isCoach ? <CoachBadge /> : null}
        </View>
        <Text style={text('caption')}>{age}</Text>
      </View>
      {menu}
    </View>
  );
}

/** One comment in the preview under a feed post: small avatar, bold name, text. */
function PreviewLine({ comment, avatarUrl, self, onOpenProfile }: { comment: PreviewComment; avatarUrl: string | null; self: boolean; onOpenProfile?: (() => void) | undefined }) {
  const { text, space } = useTheme();
  return (
    <View style={[styles.previewLine, { gap: space[2] }]} testID={`preview-comment-${comment.id}`}>
      <ProfileTap name={comment.authorName} onPress={onOpenProfile}>
        <CoachAvatar name={comment.authorName} url={avatarUrl} size={28} ring={1.5} self={self} />
      </ProfileTap>
      <Text style={[text('body'), styles.flex]} numberOfLines={3}>
        <Text style={styles.bold}>{comment.authorName}</Text> {comment.body}
      </Text>
    </View>
  );
}

export type PostVariant = 'feed' | 'pinned' | 'detail';

/**
 * One post. In the feed ("feed", or "pinned" for the coach's pinned post on top) tapping it opens the post, and the
 * newest comments show under it; on its own page ("detail") it shows the full reaction chips. A shared workout keeps
 * its card there, with the "•••" (`onMenu`) and Comment (`onOpenComments`) in it.
 */
export function PostItem({
  post,
  ctx,
  variant = 'feed',
  avatarUrl,
  avatarOf,
  photoUrls,
  fullUrls,
  pinnerName = null,
  onOpenComments,
  onMenu,
}: {
  post: FeedPost;
  ctx: PostContext;
  variant?: PostVariant;
  avatarUrl: string | null;
  /** Signed avatar link by profile photo path (for the comment preview). */
  avatarOf?: (path: string | null) => string | null;
  /** Signed links by storage path, for both the full photos and their thumbnails. */
  photoUrls: Record<string, string>;
  fullUrls: (path: string) => Promise<string | null>;
  /** Who pinned it, for "Pinned by …". */
  pinnerName?: string | null;
  /** Feed: opens the post. On the post's own page: puts the cursor in the write box. */
  onOpenComments?: () => void;
  /** The post's own page opens its own menu (deleting leaves the page). */
  onMenu?: () => void;
}) {
  const { text, space, radius, scheme } = useTheme();
  const [viewing, setViewing] = useState<string | null>(null);
  const menu = useContentMenu(ctx);
  // Photos fill the card's width (measured; estimated from the window until then), at most 70% of the screen tall.
  const screen = useWindowDimensions();
  const [photosWidth, setPhotosWidth] = useState<number | null>(null);
  const photoBox = { maxWidth: photosWidth ?? Math.max(1, screen.width - 4 * space[4]), maxHeight: Math.round(screen.height * 0.7) };
  const isCoach = ctx.coaches.has(post.authorId);
  const reactions = useReactions({ target: { postId: post.id }, rows: post.reactions, me: ctx.me, onChanged: ctx.onChanged });
  const detail = variant === 'detail';
  const pinned = variant === 'pinned';
  /** On its own page, without a card. */
  const bare = detail && !opensInCard(post);
  const preview = variant === 'feed' ? commentPreview(post.recentComments, ctx.blocked, PREVIEW_COMMENTS) : [];
  const viewAll = variant === 'feed' ? viewAllCommentsLabel(post.commentCount) : null;

  const openPhoto = (img: { path: string }) => void fullUrls(img.path).then((u) => u && setViewing(u));

  const menuButton = bare ? undefined : (
    <Pressable
      testID="post-menu"
      accessibilityRole="button"
      accessibilityLabel={`More options for ${post.authorName}’s post`}
      hitSlop={8}
      onPress={onMenu ?? (() => openPostMenu(menu, post))}
      style={({ pressed }) => [styles.menuButton, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={text('sectionHeading')}>•••</Text>
    </Pressable>
  );

  return (
    // Tap a feed post to open it. Reacting is on the reaction chip only (press and hold it for the bubble).
    <Pressable
      accessible={false}
      onPress={detail ? undefined : onOpenComments}
      // Without this the post's own page would still take the touch, and iOS holds every scroller inside whatever took
      // it: the gallery could not be swiped from a page that is not a button itself.
      disabled={detail}
      style={[
        bare ? null : postCardStyle(pinned, scheme),
        bare ? { gap: space[3] } : { padding: space[3.5], gap: space[2.5] },
      ]}
      testID={`post-${post.id}`}
      accessibilityLabel={`Post by ${post.authorName}`}
    >
      {pinned ? (
        <View style={[styles.row, { gap: 6 }]} testID="post-pinned">
          <PinIcon />
          <Text style={[text('caption'), styles.eyebrow]}>{pinnedByLabel(pinnerName)}</Text>
        </View>
      ) : null}
      <AuthorRow name={post.authorName} isCoach={isCoach} age={postAge(post.createdAt, ctx.now)} avatarUrl={avatarUrl} size={bare ? 44 : 40} menu={menuButton} self={post.authorId === ctx.me}
        onOpenProfile={ctx.onOpenProfile ? () => ctx.onOpenProfile?.({ id: post.authorId, name: post.authorName, avatarUrl }) : undefined} />

      {post.body ? <LinkedText text={post.body} testID="post-body" /> : null}
      {post.card?.kind === 'workout' ? (
        // A shared workout: sticker, Workout Summary and photos, one swipe each, every page at its own height.
        <View onLayout={(e) => setPhotosWidth(Math.round(e.nativeEvent.layout.width))} testID="post-workout">
          <WorkoutGallery
            card={post.card}
            images={post.images}
            units={ctx.units}
            authorName={post.authorName}
            width={photoBox.maxWidth}
            maxPhotoHeight={photoBox.maxHeight}
            bleed={space[3.5]}
            photoUrls={photoUrls}
            onOpenPhoto={openPhoto}
            onOpenPost={detail ? undefined : onOpenComments}
          />
        </View>
      ) : null}
      {post.card && post.card.kind !== 'workout' && post.images.length === 0 ? <CardView card={post.card} units={ctx.units} authorName={post.authorName} /> : null}
      {post.card?.kind !== 'workout' && post.images.length > 0 ? (
        <View style={{ gap: space[2] }} onLayout={(e) => setPhotosWidth(Math.round(e.nativeEvent.layout.width))} testID="post-photos">
          {galleryIsCarousel(!!post.card, post.images.length) ? (
            // Two or more photos, or a card plus photos: one swipeable gallery (card first), every page whole inside it.
            <PhotoCarousel
              images={post.images}
              card={post.card ? <CardView card={post.card} units={ctx.units} authorName={post.authorName} bare /> : undefined}
              cardFill={post.card ? cardFill(post.card, ctx.units, post.authorName) : undefined}
              onPressCard={detail ? undefined : onOpenComments}
              width={photoBox.maxWidth}
              photoUrls={photoUrls}
              onOpen={openPhoto}
            />
          ) : (
            post.images.map((img, i) => (
              // One photo whole, at its own shape: nothing is cropped.
              <Pressable
                key={img.id}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Photo ${i + 1} of ${post.images.length}. Opens full size.`}
                testID={`post-photo-${i}`}
                onPress={() => openPhoto(img)}
                style={({ pressed }) => [styles.photo, pressed && { opacity: pressedOpacity }]}
              >
                <SharpPhoto
                  full={photoUrls[img.path]}
                  thumb={photoUrls[img.thumbPath]}
                  fullKey={img.path}
                  thumbKey={img.thumbPath}
                  size={photoDisplaySize(img, photoBox)}
                  radius={radius.input}
                  testID={`post-photo-${i}-image`}
                />
              </Pressable>
            ))
          )}
        </View>
      ) : null}

      {/* The same Slack-style row on workout and sticker posts: chips, "+", and Comment on the right (not on the page of a post without a card). */}
      {bare ? reactions.row() : reactions.row({ count: post.commentCount, onOpen: onOpenComments, toWriteBox: detail })}
      {preview.length > 0 || viewAll ? (
        <View style={{ gap: 6 }} testID="comment-preview">
          {/* A plain View, not a top border: iOS can draw per-side border colours in the wrong theme. */}
          <View style={[styles.previewDivider, { marginBottom: space[2] - 6 }]} />
          {preview.map((c) => (
            <PreviewLine
              key={c.id}
              comment={c}
              avatarUrl={avatarOf?.(c.authorAvatarPath) ?? null}
              self={c.authorId === ctx.me}
              onOpenProfile={ctx.onOpenProfile ? () => ctx.onOpenProfile?.({ id: c.authorId, name: c.authorName, avatarUrl: avatarOf?.(c.authorAvatarPath) ?? null }) : undefined}
            />
          ))}
          {viewAll ? (
            <Pressable
              testID="view-all-comments"
              accessibilityRole="button"
              onPress={onOpenComments}
              style={({ pressed }) => [styles.viewAll, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('sectionHeading'), styles.counts]}>{viewAll}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {menu.element}
      <PhotoViewer url={viewing} onClose={() => setViewing(null)} />
    </Pressable>
  );
}

/** The post's "…" menu (report, block, delete), as the feed and the post page both open it. */
export function openPostMenu(menu: ReturnType<typeof useContentMenu>, post: FeedPost) {
  menu.open({ kind: 'post', id: post.id, authorId: post.authorId, authorName: post.authorName, onDelete: () => deletePost(post), keepsRecipe: post.card?.kind === 'recipe' });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  bold: { fontFamily: fontFamilyFor('sans', 800) },
  eyebrow: { color: palette.text2, fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 0.6 },
  // The coach's word is the achievement colour: a thin copper outline tag (TH3).
  coachBadge: { borderWidth: 1.5, borderColor: palette.brand, paddingHorizontal: 7, paddingVertical: 1 },
  coachBadgeText: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700) },
  menuButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  photo: { alignSelf: 'center' },
  countsLine: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  counts: { color: palette.text },
  previewDivider: { height: 1, backgroundColor: palette.divider },
  previewLine: { flexDirection: 'row', alignItems: 'flex-start' },
  viewAll: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
