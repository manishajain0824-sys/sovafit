import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { notificationText, postAge } from '@caltracker/shared';
import { NotificationsOffBanner } from '@/components/push/notifications-off-banner';
import { Screen } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { BackButton } from '@/components/ui/nav-buttons';
import { markNotificationsRead, namesOf } from '@/lib/community-api';
import { useCommunity } from '@/lib/use-community';
import { usePush } from '@/lib/use-push';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * In-app notifications: comments on my posts, reactions (grouped: "Sam and 4 others reacted to your post") and new posts by
 * the coach. Opening the list marks everything read; unread items keep their dot until the next visit.
 */
export default function NotificationsScreen() {
  const router = useRouter();
  const { text, space, radius } = useTheme();
  const { notifications, refreshNotifications } = useCommunity();
  const { refreshPermission } = usePush();
  const [names, setNames] = useState<Record<string, string>>({});
  // What was unread when the list opened, so the dots stay while it is on screen.
  const [unreadKeys, setUnreadKeys] = useState<Set<string> | null>(null);
  const actorKey = useMemo(() => [...new Set(notifications.flatMap((n) => n.actorIds))].sort().join(','), [notifications]);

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

  const now = Date.now();
  return (
    <Screen>
      <View style={[styles.row, { gap: space[2.5] }]}>
        <BackButton testID="notifications-back" accessibilityLabel="Back" fallback="/community" />
        <Text style={[text('screenTitle'), styles.flex]} accessibilityRole="header">
          Notifications
        </Text>
      </View>
      <NotificationsOffBanner
        testID="inbox-notifications-off-banner"
        heading="Notifications are off"
        caption="Turn them on to hear about workouts, messages and reactions."
      />
      {notifications.length === 0 ? <Text style={text('body')}>No activity yet</Text> : null}
      {notifications.map((n) => {
        const unread = unreadKeys?.has(n.key) ?? n.unread;
        return (
          <Pressable
            key={n.key}
            testID={`notification-${n.kind}`}
            accessibilityRole="button"
            accessibilityLabel={`${unread ? 'New. ' : ''}${notificationText(n, (id) => names[id] ?? 'Someone')}`}
            disabled={!n.postId}
            onPress={() => n.postId && router.push({ pathname: '/community/[id]', params: { id: n.postId } })}
            style={({ pressed }) => [styles.item, { borderRadius: radius.card, padding: space[4], gap: space[3] }, pressed && { opacity: pressedOpacity }]}
          >
            {unread ? <View style={[styles.dot, { borderRadius: radius.pill }]} /> : null}
            <View style={styles.flex}>
              <Text style={text('body')}>{notificationText(n, (id) => names[id] ?? 'Someone')}</Text>
              <Text style={text('caption')}>{postAge(n.createdAt, now)}</Text>
            </View>
            {n.postId ? <ChevronIcon size={18} /> : null}
          </Pressable>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  item: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surface, minHeight: 44 },
  dot: { width: 10, height: 10, backgroundColor: palette.brand },
});
