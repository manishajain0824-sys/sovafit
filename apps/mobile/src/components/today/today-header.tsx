import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { badgeLabel } from '@caltracker/shared';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { OfflineTitle } from '@/components/ui';
import { CountBadge } from '@/components/ui/count-badge';
import { accountInitials } from '@/lib/settings-logic';
import { fetchFullName, readCachedFullName } from '@/lib/today-api';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useCommunity } from '@/lib/use-community';
import { useUnreadCount } from '@/lib/use-messages';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/use-theme';

const CHAT = 'M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.3-.2-3.3-.6L4 20l1.3-3.6C4.5 15 4 13.3 4 11.5 4 7.4 7.6 4 12 4s8 3.4 8 7.5z';
const BELL = ['M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'];

/** The Coach screen (opened first, not straight into the chat: TH2 / PO 2026-11-23). */
export const COACH_HREF = '/coach';
/** The in-app notifications list: the same one as the Community bell. */
export const NOTIFICATIONS_HREF = '/community/notifications';
/** Profile (the old Settings screen). */
export const PROFILE_HREF = '/settings';

/**
 * Today's header (TH2): the date and "Hi <name>" in the serif, and three round buttons on the right: the chat bubble
 * (unread messages count; opens the Coach screen), the bell (in-app notifications; a dot when something is new) and
 * the profile initials (opens Profile). `offline`: the grey Offline pill beside the greeting while Today shows the
 * workouts saved on the phone. `workspaceName` / `onSignOut` are no longer used (kept so Today's call stays as it is).
 */
export function TodayHeader({
  date,
  greeting,
  offline = false,
}: {
  date: string;
  greeting: string;
  offline?: boolean;
  workspaceName?: string;
  onSignOut?: () => void;
}) {
  const { text, space, colors } = useTheme();
  const router = useRouter();
  const unread = badgeLabel(useUnreadCount());
  const { community, unread: news } = useCommunity();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const fullName = useCachedLoad(
    userId,
    () => (userId ? readCachedFullName(userId) : Promise.resolve(null)),
    () => (userId ? fetchFullName(userId) : Promise.resolve(null)),
    0,
  ).data;
  const initials = accountInitials(fullName, session?.user.email ?? null);
  const icon = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: colors.text, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

  return (
    <View style={[styles.row, { gap: space[2], paddingHorizontal: space[1] }]}>
      <View style={styles.flex}>
        <Text style={[text('body'), styles.date]} testID="today-date">
          {date}
        </Text>
        <OfflineTitle offline={offline}>
          <Text style={[text('screenTitle'), styles.greeting]} accessibilityRole="header" testID="today-greeting" maxFontSizeMultiplier={TITLE_MAX_SCALE} numberOfLines={2}>
            {greeting}
          </Text>
        </OfflineTitle>
      </View>
      <Pressable
        testID="today-coach-bubble"
        onPress={() => router.push(COACH_HREF)}
        accessibilityRole="button"
        accessibilityLabel={unread ? `Coach, ${unread} unread` : 'Coach'}
        style={({ pressed }) => [styles.round, pressed && styles.pressed]}
      >
        <Svg {...icon}>
          <Path d={CHAT} />
        </Svg>
        {unread ? <CountBadge label={unread} corner testID="today-coach-badge" /> : null}
      </Pressable>
      {community ? (
        <Pressable
          testID="today-bell"
          onPress={() => router.push(NOTIFICATIONS_HREF)}
          accessibilityRole="button"
          accessibilityLabel={news > 0 ? `Notifications, ${badgeLabel(news)} new` : 'Notifications'}
          style={({ pressed }) => [styles.round, pressed && styles.pressed]}
        >
          <Svg {...icon}>
            {BELL.map((d) => (
              <Path key={d} d={d} />
            ))}
          </Svg>
          {news > 0 ? <View style={styles.dot} testID="today-bell-dot" /> : null}
        </Pressable>
      ) : null}
      <Pressable
        testID="today-settings"
        onPress={() => router.push(PROFILE_HREF)}
        accessibilityRole="button"
        accessibilityLabel="Profile"
        style={({ pressed }) => [styles.round, pressed && styles.pressed]}
      >
        <Text style={[text('sectionHeading'), styles.initials]} maxFontSizeMultiplier={1.3}>
          {initials}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  date: { fontSize: 14, color: palette.text2 },
  greeting: { fontSize: 32 },
  round: {
    width: tapTarget.min,
    height: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.fill,
  },
  initials: { fontSize: 15 },
  dot: { position: 'absolute', top: 8, right: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: palette.brand, borderWidth: 2, borderColor: palette.bg },
  pressed: { opacity: pressedOpacity },
});
