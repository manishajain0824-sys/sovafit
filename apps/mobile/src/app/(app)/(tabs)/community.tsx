import { useFocusEffect } from '@/lib/use-focus-effect';
import { usePushOnce } from '@/lib/use-push-once';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { badgeLabel, coachFilterLabel, communitySubtitle, filterFeed, sortFeed, type FeedFilter } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { BellIcon, PhotoIcon } from '@/components/community/icons';
import { FeedFooter } from '@/components/community/feed-footer';
import { PostItem, ProfileTap, type PostContext } from '@/components/community/post-item';
import { ProfileCardSheet, type CardPerson } from '@/components/community/profile-card-sheet';
import { usePostMedia } from '@/components/community/use-post-media';
import { Card, ErrorText, ListScreen, OfflineTitle } from '@/components/ui';
import { CommunityFeedShapes } from '@/components/ui/loading-shapes';
import { CountBadge } from '@/components/ui/count-badge';
import { shareBoxStyle } from '@/components/ui/painter-community';
import { chipStyle, iconButtonStyle, ladderText, sectionLabelSpacing } from '@/components/ui/painter-style';
import { myProfile, namesOf, type FeedPost } from '@/lib/community-api';
import type { FeedOnly } from '@/lib/community-feed-query';
import { useLive } from '@/lib/community-live';
import { hideBlocked } from '@/lib/community-pages';
import { useCommunity } from '@/lib/use-community';
import { useCommunityFeed } from '@/lib/use-community-feed';
import { useSession } from '@/lib/session';
import { feedFilterChips, feedFilterEmpty } from '@/lib/shared-recipes-logic';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { COMMUNITY_OFFLINE_EMPTY, communityOfflineState, offlinePillA11y, UPDATING_A11Y } from '@/lib/offline-pill';
import { useSavedCopyStatus } from '@/lib/use-saved-copy-status';
import { useUnits } from '@/lib/use-units';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';

/**
 * The community feed, a tab of its own (TH3; no Back): a box to share, filters (all, the coach's posts, and wins or, once
 * recipes can be shared, recipes), pinned posts
 * first, then newest, each with its newest comments. New posts, comments and reactions arrive live.
 *
 * The feed loads as you scroll: 20 posts first, the next page before the bottom is reached, and only the posts near the
 * screen are drawn (ListScreen). The reading is in use-community-feed.ts; blocked, reported and filtered posts are
 * left out here, on every page.
 */
export default function CommunityScreen() {
  const push = usePushOnce();
  const { text, space, scheme } = useTheme();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? '';
  const units = useUnits() ?? 'lb';
  const sharing = useCommunityRecipes();
  const { community, ready, removed, offline, coaches, blocked, setBlocked, unread, refresh, reported, hideReported } = useCommunity();
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [profile, setProfile] = useState<{ name: string; avatarPath: string | null } | null>(null);
  const [coachNames, setCoachNames] = useState<Record<string, string>>({});
  const [cardFor, setCardFor] = useState<CardPerson | null>(null);

  // My photo is an extra (the feed shows without it), fetched on arrival and pull to refresh only, not on every live
  // change. The header shows no member count, so it isn't fetched.
  const loadExtras = useCallback(() => {
    if (!community) return;
    void myProfile()
      .then((p) => p && setProfile(p))
      .catch(() => undefined);
  }, [community]);

  const coachKey = [...coaches].sort().join(',');
  // Wins, recipes and the coach's posts read their own older pages (a filter never pages through every post).
  const only = useMemo<FeedOnly | null>(
    () => (filter === 'all' ? null : filter === 'coach' ? { filter, coachIds: coachKey ? coachKey.split(',') : [] } : { filter }),
    [filter, coachKey],
  );
  // Build 18 ("stale-while-revalidate"): the feed saved at the last read shows at once, then the server's replaces it.
  const feed = useCommunityFeed(me, community?.id ?? null, only);
  const { reload, restart, postChanged, topUp } = feed;
  const posts = feed.view.posts;
  const error: ShownError | null = feed.view.failed ? { code: 'community_load_failed' } : null;
  // "Updating…" beside the title while the saved feed is on screen and a read is in flight (savedCopyStatus).
  const feedFromSaved = feed.view.fromSaved;
  const feedLoading = feed.view.loading;
  /** Reads the top again; the loaded pages and the place in the list stay. */
  const load = useCallback(() => reload().then(() => setNow(Date.now())), [reload]);
  // The post whose page was opened: read again on coming back, wherever it is in the list.
  const opened = useRef<string | null>(null);

  useEffect(() => {
    const ids = coachKey ? coachKey.split(',') : [];
    let alive = true;
    void namesOf(ids)
      .then((n) => alive && setCoachNames(n))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [coachKey]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      loadExtras();
    }, [refresh, loadExtras]),
  );
  // Its own effect: it runs again once the feed can be read, without fetching the community and my photo again.
  useFocusEffect(
    useCallback(() => {
      if (opened.current) postChanged(opened.current);
      opened.current = null;
      void load();
    }, [load, postChanged]),
  );

  useLive(
    community
      ? [
          // Deletes arrive as an update of the community row.
          { table: 'communities', filter: `id=eq.${community.id}` },
          { table: 'community_posts', filter: `community_id=eq.${community.id}` },
          { table: 'community_comments', filter: `community_id=eq.${community.id}` },
          { table: 'community_reactions', filter: `community_id=eq.${community.id}` },
        ]
      : [],
    () => void load(),
  );

  // Someone I blocked is hidden in everything loaded at once (posts, preview comments, reactions), whatever page it is on.
  const visible = useMemo(() => sortFeed(hideBlocked(posts ?? [], blocked)).filter((p) => !reported.has(p.id)), [posts, blocked, reported]);
  const shown = useMemo(() => filterFeed(visible, filter, coaches), [visible, filter, coaches]);
  const myAvatarPaths = useMemo(() => [profile?.avatarPath ?? null], [profile]);
  const media = usePostMedia(visible, myAvatarPaths, blocked);
  // Fewer rows than a page on screen while the server has more (a filter, blocked or reported posts): read on.
  const older = feed.view.older;
  const loaded = posts !== null;
  useEffect(() => {
    if (loaded) topUp(shown.length);
  }, [loaded, topUp, shown.length, older]);
  const workspaceId = community?.workspaceId ?? null;
  const ctx = useMemo<PostContext | null>(
    () =>
      workspaceId
        ? {
            me,
            workspaceId,
            coaches,
            blocked,
            units,
            now,
            // Each row passes its own (FeedRow): only the post that changed is read again.
            onChanged: () => void load(),
            // Hidden at once (hideBlocked); the read brings the counts and the saved copy up to date.
            onBlocked: (id) => {
              setBlocked(new Set([...blocked, id]));
              void load();
            },
            onReported: hideReported,
            onOpenProfile: setCardFor,
          }
        : null,
    [me, workspaceId, coaches, blocked, units, now, load, setBlocked, hideReported],
  );
  const { avatarUrl, avatarOf, photos, fullUrl } = media;
  const renderRow = useCallback(
    (p: FeedPost) =>
      ctx ? (
        <FeedRow
          post={p}
          ctx={ctx}
          onPostChanged={postChanged}
          pinnerName={p.pinnedBy ? (coachNames[p.pinnedBy] ?? null) : null}
          avatarUrl={avatarUrl(p)}
          avatarOf={avatarOf}
          photoUrls={photos}
          fullUrls={fullUrl}
          onOpenComments={() => {
            opened.current = p.id;
            push({ pathname: '/community/[id]', params: { id: p.id } });
          }}
        />
      ) : null,
    [ctx, postChanged, coachNames, avatarUrl, avatarOf, photos, fullUrl, push],
  );

  const badge = badgeLabel(unread);
  const subtitle = communitySubtitle(workspace?.workspaceName ?? null);
  const filters = feedFilterChips(sharing, coachFilterLabel([...coaches].map((id) => coachNames[id] ?? '')));
  const bellButton = iconButtonStyle(scheme);
  const offlineState = communityOfflineState({ ready, offline, hasCommunity: community !== null });
  // "Updating…" / Offline beside the title, with the 15 s cap (useSavedCopyStatus).
  const feedStatus = useSavedCopyStatus({ fromSaved: feedFromSaved, loading: feedLoading, offline: offlineState === 'pill' });
  const feedUpdating = feedStatus === 'updating';

  const header = (
    <View style={{ gap: space[6] }}>
      <View style={[styles.row, { gap: space[2.5] }]}>
        <View style={styles.flex} accessibilityRole="header" accessible accessibilityLabel={[
            'Community',
            subtitle,
            feedStatus === 'offline' ? offlinePillA11y(false).label : null,
            feedUpdating ? UPDATING_A11Y : null,
          ]
            .filter(Boolean)
            .join(', ')}>
          <OfflineTitle
            offline={feedStatus === 'offline'}
            updating={feedUpdating}
          >
            <Text style={text('screenTitle')} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
              Community
            </Text>
          </OfflineTitle>
          {subtitle ? (
            <Text style={text('caption')} testID="community-subtitle">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {community ? (
          <Pressable
            testID="community-notifications"
            accessibilityRole="button"
            accessibilityLabel={badge ? `Notifications, ${badge} new` : 'Notifications'}
            onPress={() => push('/community/notifications')}
            hitSlop={bellButton.hitSlop}
            style={({ pressed }) => [bellButton.box, pressed && { opacity: pressedOpacity }]}
          >
            <BellIcon />
            {badge ? <CountBadge label={badge} corner /> : null}
          </Pressable>
        ) : null}
      </View>

      {!ready ? <CommunityFeedShapes label="Loading" /> : null}
      {ready && removed ? (
        <Card>
          <Text style={text('sectionHeading')} testID="community-removed">
            You’re not in the community right now.
          </Text>
          <Text style={text('body')}>Your coach has taken you out of the group. You can still train and message your coach as usual.</Text>
        </Card>
      ) : null}
      {offlineState === 'empty' ? (
        <Text style={text('body')} testID="community-offline">
          {COMMUNITY_OFFLINE_EMPTY}
        </Text>
      ) : null}

      {community && ctx ? (
        <View style={{ gap: space[3.5] }}>
          <View style={[shareBoxStyle(scheme), { gap: space[2.5], paddingHorizontal: space[3], paddingVertical: space[2.5] }]}>
            <ProfileTap
              name={profile?.name ?? 'You'}
              onPress={me ? () => setCardFor({ id: me, name: profile?.name ?? 'You', avatarUrl: media.avatarOf(profile?.avatarPath ?? null) }) : undefined}
            >
              <CoachAvatar name={profile?.name ?? 'You'} url={media.avatarOf(profile?.avatarPath ?? null)} size={40} ring={2} self />
            </ProfileTap>
            <Pressable
              testID="community-new-post"
              accessibilityRole="button"
              accessibilityLabel="New post. Share a win or ask the group"
              onPress={() => push('/community/new')}
              style={({ pressed }) => [styles.shareText, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('body'), styles.placeholder]}>Share a win or ask the group…</Text>
            </Pressable>
            <Pressable
              testID="community-new-photo"
              accessibilityRole="button"
              accessibilityLabel="New post with photos"
              onPress={() => push({ pathname: '/community/new', params: { photos: '1' } })}
              hitSlop={bellButton.hitSlop}
              style={({ pressed }) => [bellButton.box, pressed && { opacity: pressedOpacity }]}
            >
              <PhotoIcon />
            </Pressable>
          </View>
          <Text style={text('caption')}>Your coach’s clients see your name and photo.</Text>

          <View style={[styles.row, styles.wrap, { gap: space[2] }]} accessibilityRole="tablist" accessibilityLabel="Filter posts">
            {filters.map((f) => {
              const on = filter === f.key;
              const chip = chipStyle(on, scheme);
              return (
                <Pressable
                  key={f.key}
                  testID={`community-filter-${f.key}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setFilter(f.key)}
                  hitSlop={chip.hitSlop}
                  style={({ pressed }) => [chip.box, pressed && { opacity: pressedOpacity }]}
                >
                  <Text style={chip.text}>{f.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
          {posts === null && !error ? <CommunityFeedShapes /> : null}
          {posts !== null && visible.length === 0 && older === 'end' ? (
            <Text style={text('body')} testID="community-empty">
              No posts yet. Say hello!
            </Text>
          ) : null}
          {posts !== null && visible.length > 0 && shown.length === 0 && older === 'end' ? (
            <Text style={text('body')} testID="community-filter-empty">
              {feedFilterEmpty(filter)}
            </Text>
          ) : null}
          {shown.length > 0 ? (
            <Text accessibilityRole="header" style={[ladderText('sectionLabel', scheme), sectionLabelSpacing]}>
              Recent posts
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      <ListScreen
        testID="community-feed"
        data={community && ctx ? shown : NO_POSTS}
        keyOf={postKey}
        renderRow={renderRow}
        header={header}
        footer={community && ctx && older !== 'idle' && older !== 'end' ? <FeedFooter older={older} onRetry={feed.retryOlder} /> : undefined}
        rowGap={space[3.5]}
        refreshing={refreshing}
        // Pull to refresh goes back to the first page.
        onRefresh={() => {
          setRefreshing(true);
          loadExtras();
          void Promise.all([refresh(), restart().then(() => setNow(Date.now()))]).finally(() => setRefreshing(false));
        }}
        onEndReached={feed.loadOlder}
      />
      {community ? <ProfileCardSheet person={cardFor} communityId={community.id} me={me} onClose={() => setCardFor(null)} /> : null}
    </>
  );
}

const NO_POSTS: FeedPost[] = [];
const postKey = (p: FeedPost) => p.id;

type RowProps = Omit<Parameters<typeof PostItem>[0], 'variant'> & { onPostChanged: (id: string) => void };

/** One post of the feed. Its own changes (a reaction, a delete) read just this post again, not the whole feed. */
function FeedRow({ post, ctx, onPostChanged, ...rest }: RowProps) {
  const own = useMemo<PostContext>(() => ({ ...ctx, onChanged: () => onPostChanged(post.id) }), [ctx, onPostChanged, post.id]);
  return <PostItem post={post} ctx={own} variant={post.pinnedAt ? 'pinned' : 'feed'} {...rest} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
  shareText: { flex: 1, minHeight: 44, justifyContent: 'center' },
  placeholder: { color: palette.text2 },
});
