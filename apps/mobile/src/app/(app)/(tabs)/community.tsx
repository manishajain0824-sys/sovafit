import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { badgeLabel, coachFilterLabel, communitySubtitle, filterFeed, sortFeed, withoutBlocked, type FeedFilter } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { BellIcon, PhotoIcon } from '@/components/community/icons';
import { PostItem, ProfileTap, type PostContext } from '@/components/community/post-item';
import { ProfileCardSheet, type CardPerson } from '@/components/community/profile-card-sheet';
import { usePostMedia } from '@/components/community/use-post-media';
import { Card, ErrorText, OfflineTitle, Screen } from '@/components/ui';
import { CountBadge } from '@/components/ui/count-badge';
import { loadFeed, myProfile, namesOf, type FeedPost } from '@/lib/community-api';
import { cacheFeed, readCachedFeed } from '@/lib/community-cache';
import { useLive } from '@/lib/community-live';
import { useCommunity } from '@/lib/use-community';
import { useSession } from '@/lib/session';
import { COMMUNITY_OFFLINE_EMPTY, communityOfflineState, offlinePillA11y, UPDATING_A11Y } from '@/lib/offline-pill';
import { useSavedCopyStatus } from '@/lib/use-saved-copy-status';
import { useUnits } from '@/lib/use-units';
import { chipOnEdge, chipOnFill, chipOnText, elevatedFill, palette, pressedOpacity, TITLE_MAX_SCALE, pillFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';

/**
 * The community feed, a tab of its own (TH3; no Back): a box to share, filters (all, the coach's posts, wins), pinned posts
 * first, then newest, each with its newest comments. New posts, comments and reactions arrive live.
 */
export default function CommunityScreen() {
  const router = useRouter();
  const { text, space, radius, lift, restyled, hairline } = useTheme();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? '';
  const units = useUnits() ?? 'lb';
  const { community, ready, removed, offline, coaches, blocked, setBlocked, unread, refresh, reported, hideReported } = useCommunity();
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [error, setError] = useState<ShownError | null>(null);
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

  // Build 18 ("stale-while-revalidate"): the feed saved at the last read shows at once, then the server's replaces it.
  const feedShown = useRef<string | null>(null);
  const postsRef = useRef(posts);
  postsRef.current = posts;
  // "Updating…" beside the title while the saved feed is on screen and a read is in flight (savedCopyStatus).
  const [feedFromSaved, setFeedFromSaved] = useState(false);
  const inFlight = useRef(0);
  const [feedLoading, setFeedLoading] = useState(false);
  useEffect(() => {
    if (!community || !me) return;
    let alive = true;
    void readCachedFeed(me, community.id).then((saved) => {
      if (!alive || !saved || feedShown.current === community.id || postsRef.current !== null) return;
      setPosts(saved);
      setFeedFromSaved(true);
    });
    return () => {
      alive = false;
    };
  }, [community, me]);

  const load = useCallback(async () => {
    if (!community) return;
    inFlight.current += 1;
    setFeedLoading(true);
    try {
      const fresh = await loadFeed(community.id);
      feedShown.current = community.id;
      setPosts(fresh);
      setError(null);
      if (me) void cacheFeed(me, community.id, fresh);
    } catch {
      setError({ code: 'community_load_failed' });
    }
    // Fresh feed in, or the read failed (its error or the Offline pill shows instead): no longer "Updating…".
    setFeedFromSaved(false);
    inFlight.current -= 1;
    if (inFlight.current === 0) setFeedLoading(false);
    setNow(Date.now());
  }, [community, me]);

  const coachKey = [...coaches].sort().join(',');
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
      void load();
      loadExtras();
    }, [refresh, load, loadExtras]),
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

  const visible = useMemo(() => sortFeed(withoutBlocked(posts ?? [], blocked)).filter((p) => !reported.has(p.id)), [posts, blocked, reported]);
  const shown = useMemo(() => filterFeed(visible, filter, coaches), [visible, filter, coaches]);
  const myAvatarPaths = useMemo(() => [profile?.avatarPath ?? null], [profile]);
  const media = usePostMedia(visible, myAvatarPaths, blocked);
  const ctx: PostContext | null = community
    ? {
        me,
        workspaceId: community.workspaceId,
        coaches,
        blocked,
        units,
        now,
        onChanged: () => void load(),
        onBlocked: (id) => setBlocked(new Set([...blocked, id])),
        onReported: hideReported,
        onOpenProfile: setCardFor,
      }
    : null;

  const badge = badgeLabel(unread);
  const subtitle = communitySubtitle(workspace?.workspaceName ?? null);
  const filters: { key: FeedFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'coach', label: coachFilterLabel([...coaches].map((id) => coachNames[id] ?? '')) },
    { key: 'wins', label: 'Wins' },
  ];
  const circle = [styles.circle, { borderRadius: radius.pill }];
  const offlineState = communityOfflineState({ ready, offline, hasCommunity: community !== null });
  // "Updating…" / Offline beside the title, with the 15 s cap (useSavedCopyStatus).
  const feedStatus = useSavedCopyStatus({ fromSaved: feedFromSaved, loading: feedLoading, offline: offlineState === 'pill' });
  const feedUpdating = feedStatus === 'updating';

  return (
    <Screen
      inTabs
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        loadExtras();
        void Promise.all([refresh(), load()]).finally(() => setRefreshing(false));
      }}
    >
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
            <Text style={text('caption')} testID="community-subtitle" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {community ? (
          <Pressable
            testID="community-notifications"
            accessibilityRole="button"
            accessibilityLabel={badge ? `Notifications, ${badge} new` : 'Notifications'}
            onPress={() => router.push('/community/notifications')}
            style={({ pressed }) => [circle, restyled && styles.filterWhite, lift(), pressed && { opacity: pressedOpacity }]}
          >
            <BellIcon />
            {badge ? <CountBadge label={badge} corner /> : null}
          </Pressable>
        ) : null}
      </View>

      {!ready ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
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
          <View style={[styles.row, styles.shareBox, lift(), { borderRadius: radius.card, gap: space[2.5], paddingHorizontal: space[3], paddingVertical: space[2.5] }]}>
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
              onPress={() => router.push('/community/new')}
              style={({ pressed }) => [styles.shareText, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('body'), styles.placeholder]}>Share a win or ask the group…</Text>
            </Pressable>
            <Pressable
              testID="community-new-photo"
              accessibilityRole="button"
              accessibilityLabel="New post with photos"
              onPress={() => router.push({ pathname: '/community/new', params: { photos: '1' } })}
              style={({ pressed }) => [circle, pressed && { opacity: pressedOpacity }]}
            >
              <PhotoIcon />
            </Pressable>
          </View>
          <Text style={text('caption')}>Your coach’s clients see your name and photo.</Text>

          <View style={[styles.row, styles.wrap, { gap: space[2] }]} accessibilityRole="tablist" accessibilityLabel="Filter posts">
            {filters.map((f) => {
              const on = filter === f.key;
              return (
                <Pressable
                  key={f.key}
                  testID={`community-filter-${f.key}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setFilter(f.key)}
                  style={({ pressed }) => [styles.filter, { borderRadius: radius.pill, paddingHorizontal: space[3.5] }, on ? [styles.filterOn, hairline()] : [restyled && styles.filterPill, lift('button')], pressed && { opacity: pressedOpacity }]}
                >
                  <Text style={[text('sectionHeading'), on ? styles.filterOnText : styles.ink]}>{f.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
          {posts === null && !error ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading posts" /> : null}
          {posts !== null && visible.length === 0 ? (
            <Text style={text('body')} testID="community-empty">
              No posts yet. Say hello!
            </Text>
          ) : null}
          {posts !== null && visible.length > 0 && shown.length === 0 ? (
            <Text style={text('body')} testID="community-filter-empty">
              {filter === 'wins' ? 'No wins shared yet. Share a workout or a sticker!' : 'Nothing here yet.'}
            </Text>
          ) : null}
          {shown.map((p) => (
            <PostItem
              key={p.id}
              post={p}
              ctx={ctx}
              variant={p.pinnedAt ? 'pinned' : 'feed'}
              pinnerName={p.pinnedBy ? (coachNames[p.pinnedBy] ?? null) : null}
              avatarUrl={media.avatarUrl(p)}
              avatarOf={media.avatarOf}
              photoUrls={media.photos}
              fullUrls={media.fullUrl}
              onOpenComments={() => router.push({ pathname: '/community/[id]', params: { id: p.id } })}
            />
          ))}
          <ProfileCardSheet person={cardFor} communityId={community.id} me={me} onClose={() => setCardFor(null)} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
  ink: { color: palette.text },
  circle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  shareBox: { backgroundColor: palette.card },
  shareText: { flex: 1, minHeight: 44, justifyContent: 'center' },
  placeholder: { color: palette.text2 },
  filter: { minHeight: 44, justifyContent: 'center', borderWidth: 1.5, borderColor: palette.line },
  // Light-theme refresh: unselected filters are white pills with lift('button'); dark: charcoal pills.
  filterWhite: { backgroundColor: elevatedFill },
  filterPill: { backgroundColor: pillFill },
  // Selected chip: the solid ink (dark: ivory) fill (UI rules §2.4).
  filterOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  filterOnText: { color: chipOnText },
});
