import { useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  NOTIFICATION_FILTERS,
  filterNotifications,
  notificationAction,
  notificationBadge,
  notificationText,
  notificationWho,
  postAge,
  sectionNotifications,
  type NotificationFilter,
  type NotificationItem,
} from '@caltracker/shared';
import { colors } from '@caltracker/design-tokens';
import { NotificationsOffBanner } from '@/components/push/notifications-off-banner';
import { Screen } from '@/components/ui';
import { Chip, Pill } from '@/components/ui/kit-parts';
import { inboxRowStyle } from '@/components/ui/painter-community';
import { ladderText, sectionLabelSpacing } from '@/components/ui/painter-style';
import { BackButton } from '@/components/ui/nav-buttons';
import { CoachAvatar } from '@/components/coach-avatar';
import { markNotificationsRead, namesOf, postTitlesOf } from '@/lib/community-api';
import { newSharesLine } from '@/lib/recipes-logic';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { useCommunity } from '@/lib/use-community';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { usePush } from '@/lib/use-push';
import { fontFamilyFor } from '@/theme/fonts';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * In-app notifications (redesign): rounded cards in New / This week / Earlier, an avatar (stacked for "X and N others") with a
 * heart or speech-bubble badge, "time · post title" under the sentence, a dot and a brighter card while unread, filter chips
 * and a "Read all" pill. Opening the list marks everything read; unread items keep their dot until the next visit or "Read all".
 */
export default function NotificationsScreen() {
  const router = useRouter();
  const { text, space, scheme } = useTheme();
  const { notifications, refreshNotifications } = useCommunity();
  const { refreshPermission } = usePush();
  const newRecipes = useNewRecipeCount();
  const [names, setNames] = useState<Record<string, string>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<NotificationFilter>('all');
  // What was unread when the list opened, so the dots stay while it is on screen. "Read all" empties it.
  const [unreadKeys, setUnreadKeys] = useState<Set<string> | null>(null);
  const actorKey = useMemo(() => [...new Set(notifications.flatMap((n) => n.actorIds))].sort().join(','), [notifications]);
  const postKey = useMemo(() => [...new Set(notifications.flatMap((n) => (n.postId ? [n.postId] : [])))].sort().join(','), [notifications]);

  useFocusEffect(
    useCallback(() => {
      void refreshNotifications();
      refreshPermission(); // back from iPhone Settings
    }, [refreshNotifications, refreshPermission]),
  );

  useEffect(() => {
    if (unreadKeys !== null || notifications.length === 0) return;
    setUnreadKeys(new Set(notifications.filter((n) => n.unread).map((n) => n.key)));
    if (notifications.some((n) => n.unread)) void markNotificationsRead().then(refreshNotifications).catch(() => undefined);
  }, [notifications, unreadKeys, refreshNotifications]);

  useEffect(() => {
    let alive = true;
    void namesOf(actorKey ? actorKey.split(',') : []).then((n) => alive && setNames(n)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [actorKey]);

  useEffect(() => {
    let alive = true;
    void postTitlesOf(postKey ? postKey.split(',') : []).then((t) => alive && setTitles(t)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [postKey]);

  const nameOf = useCallback((id: string) => names[id] ?? 'Someone', [names]);
  const isUnread = useCallback((n: NotificationItem) => unreadKeys?.has(n.key) ?? n.unread, [unreadKeys]);
  const now = Date.now();
  const sections = useMemo(() => sectionNotifications(filterNotifications(notifications, filter), isUnread, Date.now()), [notifications, filter, isUnread]);
  const anyUnread = notifications.some(isUnread);

  const readAll = () => {
    setUnreadKeys(new Set());
    void markNotificationsRead().then(refreshNotifications).catch(() => undefined);
  };

  const c = colors[scheme];
  return (
    <Screen>
      {/* Wraps at large text: "Read all" drops below instead of squeezing the title into a mid-word break. */}
      <View style={[styles.row, styles.wrap, { gap: space[2.5] }]}>
        <BackButton testID="notifications-back" accessibilityLabel="Back" fallback="/community" />
        <Text style={[text('screenTitle'), styles.shrink]} maxFontSizeMultiplier={TITLE_MAX_SCALE} accessibilityRole="header">
          Notifications
        </Text>
        {anyUnread ? (
          <Pill
            testID="notifications-read-all"
            label="Read all"
            accessibilityLabel="Mark all notifications read"
            onPress={readAll}
            icon={<ReadAllIcon color={c.copperText} />}
          />
        ) : null}
      </View>
      <NotificationsOffBanner
        testID="inbox-notifications-off-banner"
        heading="Notifications are off"
        caption="Turn them on to hear about workouts, messages and reactions."
      />
      <View style={[styles.row, { gap: space[2] }]} accessibilityRole="tablist">
        {NOTIFICATION_FILTERS.map((f) => (
          <Chip key={f.key} testID={`notifications-filter-${f.key}`} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </View>
      {newRecipes > 0 ? (
        <Pressable
          testID="notification-recipes"
          accessibilityRole="button"
          accessibilityLabel={`New. ${newSharesLine(newRecipes)}`}
          accessibilityHint="Opens Recipes"
          onPress={() => router.push('/recipes')}
          style={({ pressed }) => [inboxRowStyle(true, scheme), { padding: space[3], gap: space[3] }, pressed && { opacity: pressedOpacity }]}
        >
          <View style={[styles.row, { gap: 6 }, styles.flex]}>
            <View testID="notification-recipes-dot" style={[styles.dot, { backgroundColor: c.brand }]} />
            <Text style={[text('body'), styles.flex]}>{newSharesLine(newRecipes)}</Text>
          </View>
        </Pressable>
      ) : null}
      {sections.length === 0 && newRecipes === 0 ? <Text style={text('body')}>{notifications.length === 0 ? 'No activity yet' : 'Nothing here'}</Text> : null}
      {sections.map((section) => (
        <View key={section.key} style={{ gap: space[2] }} testID={`notifications-section-${section.key}`}>
          <View style={[styles.between, sectionLabelSpacing]}>
            <Text style={ladderText('sectionLabel', scheme)} accessibilityRole="header">
              {section.title}
            </Text>
            <Text style={[text('caption'), { color: c.text2 }]}>{section.count}</Text>
          </View>
          {section.items.map((n) => {
            const unread = isUnread(n);
            const who = notificationWho(n.actorIds.map(nameOf), n.actorIds.length);
            const action = notificationAction(n);
            const title = n.postId ? titles[n.postId] : undefined;
            const badge = notificationBadge(n.kind);
            return (
              <Pressable
                key={n.key}
                testID={`notification-${n.kind}`}
                accessibilityRole="button"
                accessibilityLabel={`${unread ? 'New. ' : ''}${notificationText(n, nameOf)}`}
                disabled={!n.postId}
                onPress={() => n.postId && router.push({ pathname: '/community/[id]', params: { id: n.postId } })}
                style={({ pressed }) => [
                  inboxRowStyle(unread, scheme),
                  { padding: space[3], gap: space[3] },
                  pressed && { opacity: pressedOpacity },
                ]}
              >
                <AvatarStack names={n.actorIds.map(nameOf)} badge={badge} ring={unread ? c.selectedTint : c.card} />
                <View style={[styles.flex, { gap: 2 }]}>
                  <Text style={text('body')}>
                    <Text style={styles.bold}>{who}</Text> {action}
                  </Text>
                  <View style={[styles.row, { gap: 6 }]}>
                    {unread ? <View testID="notification-unread-dot" style={[styles.dot, { backgroundColor: c.brand }]} /> : null}
                    <Text style={[text('caption'), { color: c.text2 }, styles.shrink]}>
                      {title ? `${postAge(n.createdAt, now)} · ${title}` : postAge(n.createdAt, now)}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </Screen>
  );
}

/** One 44 pt avatar, or two overlapping smaller ones when several people are involved, with a heart / bubble badge. */
function AvatarStack({ names, badge, ring }: { names: string[]; badge: 'reaction' | 'comment' | null; ring: string }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  const stacked = names.length > 1;
  return (
    <View style={styles.avatarBox} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {stacked ? (
        <>
          <View style={styles.stackBack}>
            <CoachAvatar name={names[1] ?? 'Someone'} url={null} size={30} ring={2} />
          </View>
          <View style={styles.stackFront}>
            <CoachAvatar name={names[0] ?? 'Someone'} url={null} size={32} ring={2} />
          </View>
        </>
      ) : (
        <CoachAvatar name={names[0] ?? 'Someone'} url={null} size={44} />
      )}
      {badge ? (
        <View style={[styles.badge, { backgroundColor: badge === 'reaction' ? c.brand : c.success, borderColor: ring }]}>
          <Svg width={10} height={10} viewBox="0 0 24 24" fill={c.bg} accessible={false}>
            <Path d={badge === 'reaction' ? HEART : BUBBLE} />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

const HEART = 'M12 21s-7-4.6-9.3-9.1C1 8.5 3 5 6.5 5c2 0 3.5 1.1 5.5 3.3C14 6.1 15.5 5 17.5 5 21 5 23 8.5 21.3 11.9 19 16.4 12 21 12 21z';
const BUBBLE = 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1z';

function ReadAllIcon({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Path d="M2 12.5l5 5L17 7M12 16.5l1 1L22 7" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  wrap: { flexWrap: 'wrap' },
  bold: { fontFamily: fontFamilyFor('sans', 800) },
  dot: { width: 7, height: 7, borderRadius: 4 },
  avatarBox: { width: 44, height: 44 },
  stackBack: { position: 'absolute', left: 0, top: 0 },
  stackFront: { position: 'absolute', left: 12, top: 12 },
  badge: { position: 'absolute', right: -4, bottom: -4, width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
