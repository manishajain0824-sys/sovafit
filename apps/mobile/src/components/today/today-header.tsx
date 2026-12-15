import { useRouter } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { badgeLabel } from '@caltracker/shared';
import { DARK_REFRESH_PHOTO_OPACITY, heroButtonFill, heroDateText, palette, pressedOpacity, space as SPACE, TITLE_MAX_SCALE, todayHeroScrim } from '@/theme/theme';
import { OfflineTitle } from '@/components/ui';
import { CountBadge } from '@/components/ui/count-badge';
import { PhotoCircle, useMyPhotoUrl } from '@/components/profile/profile-photo';
import { accountInitials } from '@/lib/settings-logic';
import { fetchFullName, readCachedFullName } from '@/lib/today-api';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useCommunity } from '@/lib/use-community';
import { useUnreadCount } from '@/lib/use-messages';
import { useGroupUnreadCount } from '@/lib/use-groups';
import { useSession } from '@/lib/session';
import { TODAY_TOP } from '@/lib/today-nav';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import mountainDark from '../../../assets/images/today/mountain-dark.webp';
import mountainLight from '../../../assets/images/today/mountain-light.webp';

const CHAT = 'M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.3-.2-3.3-.6L4 20l1.3-3.6C4.5 15 4 13.3 4 11.5 4 7.4 7.6 4 12 4s8 3.4 8 7.5z';
const BELL = ['M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'];

const { coach: COACH_HREF, notifications: NOTIFICATIONS_HREF, profile: PROFILE_HREF } = TODAY_TOP;

/** The header block's height (buttons, greeting, date) before the first card: the card overlaps the photo's foot. */
export const TODAY_HEADER_MIN = 204;
/** How far the first card sits over the bottom of the photo (TD1). */
const CARD_OVERLAP = 74;
/** The gap between Today's cards (today.tsx). */
export const TODAY_GAP = SPACE[3.5];
/** The cropped photo's shape (height / width) and where its highest peak sits in it (0 = top). */
const PHOTO_ASPECT = 1100 / 1024;
const PHOTO_PEAK = 0.574;

/**
 * Today's hero (TD1, ui-rules §2.10): our own mountain photo, full bleed behind the greeting and under the status bar,
 * Dark and Light versions. The peak sits a little below the greeting, the photo fades into the page at the bottom,
 * and in Dark a left-side fade keeps the greeting readable. Decorative: VoiceOver skips it.
 */
export function TodayBackdrop() {
  const { scheme, refresh, darkRefresh } = useTheme();
  const { width } = useWindowDimensions();
  const top = useSafeAreaInsets().top;
  const height = top + SPACE[1] + TODAY_HEADER_MIN + TODAY_GAP + CARD_OVERLAP;
  // On a phone the photo is drawn a little wider than the screen (TD1's crop); on iPad it just covers the width.
  const photoWidth = width < 600 ? width * 1.18 : width;
  const photoHeight = photoWidth * PHOTO_ASPECT;
  const photoTop = Math.min(0, height * 0.57 - photoHeight * PHOTO_PEAK);
  return (
    <View style={[styles.backdrop, { height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="today-hero">
      <Image
        source={scheme === 'dark' ? mountainDark : mountainLight}
        // Dark-theme refresh: the mountain is dimmed (restrained, like the website's assessment photo).
        style={{ position: 'absolute', right: 0, top: photoTop, width: photoWidth, height: photoHeight, ...(darkRefresh && { opacity: DARK_REFRESH_PHOTO_OPACITY }) }}
        resizeMode="cover"
      />
      <View style={[StyleSheet.absoluteFill, { backgroundImage: todayHeroScrim(scheme, refresh, darkRefresh) }]} />
    </View>
  );
}

/**
 * Today's header (TD1): three round buttons on the right, over the photo: the chat bubble (unread messages count;
 * opens the chat with the coach), the bell (in-app notifications; a dot when something is new) and the profile photo or
 * initials (opens Profile). Under them "Hi <name>" in the serif and the date. `offline`: the grey Offline pill beside the
 * greeting while Today shows the workouts saved on the phone; `updating`: "Updating…" there while Today shows its saved
 * copy and the fresh read is on its way (build 18). `workspaceName` / `onSignOut` are no longer used (kept
 * so Today's call stays as it is).
 */
export function TodayHeader({
  date,
  greeting,
  offline = false,
  updating = false,
  busy = false,
}: {
  date: string;
  greeting: string;
  offline?: boolean;
  updating?: boolean;
  /** With `offline`: the pill says "Server busy" (slow server) instead of Offline. */
  busy?: boolean;
  workspaceName?: string;
  onSignOut?: () => void;
}) {
  const { text, space, colors, lift, restyled } = useTheme();
  const router = useRouter();
  const unread = badgeLabel(useUnreadCount() + useGroupUnreadCount());
  // The bell always shows (review, build 12): while the community loads or is offline it has no count.
  const { unread: news } = useCommunity();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const fullName = useCachedLoad(
    userId,
    () => (userId ? readCachedFullName(userId) : Promise.resolve(null)),
    () => (userId ? fetchFullName(userId) : Promise.resolve(null)),
    0,
  ).data;
  const initials = accountInitials(fullName, session?.user.email ?? null);
  const photo = useMyPhotoUrl(userId);
  const icon = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: colors.text, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

  return (
    <View style={{ minHeight: TODAY_HEADER_MIN, gap: space[3.5] }}>
      <View style={[styles.row, styles.end, { gap: space[2] }]}>
        <Pressable
          testID="today-coach-bubble"
          onPress={() => router.push(COACH_HREF)}
          accessibilityRole="button"
          accessibilityLabel={unread ? `Coach, ${unread} unread` : 'Coach'}
          style={({ pressed }) => [styles.round, lift(), pressed && styles.pressed]}
        >
          <Svg {...icon}>
            <Path d={CHAT} />
          </Svg>
          {unread ? <CountBadge label={unread} corner testID="today-coach-badge" /> : null}
        </Pressable>
        <Pressable
          testID="today-bell"
          onPress={() => router.push(NOTIFICATIONS_HREF)}
          accessibilityRole="button"
          accessibilityLabel={news > 0 ? `Notifications, ${badgeLabel(news)} new` : 'Notifications'}
          style={({ pressed }) => [styles.round, lift(), pressed && styles.pressed]}
        >
          <Svg {...icon}>
            {BELL.map((d) => (
              <Path key={d} d={d} />
            ))}
          </Svg>
          {news > 0 ? <View style={styles.dot} testID="today-bell-dot" /> : null}
        </Pressable>
        <Pressable
          testID="today-settings"
          onPress={() => router.push(PROFILE_HREF)}
          accessibilityRole="button"
          accessibilityLabel="Profile"
          style={({ pressed }) => [styles.round, lift(), pressed && styles.pressed]}
        >
          {photo.url ? (
            <PhotoCircle url={photo.url} initials={initials} size={tapTarget.min} testID="today-profile-photo" />
          ) : (
            <Text style={[text('sectionHeading'), styles.initials]} maxFontSizeMultiplier={1.3}>
              {initials}
            </Text>
          )}
        </Pressable>
      </View>
      <View style={{ paddingHorizontal: space[1], gap: space[1] }}>
        <OfflineTitle offline={offline} updating={updating} busy={busy}>
          <Text style={[text('screenTitle'), styles.greeting, restyled && styles.greetingRefresh]} accessibilityRole="header" testID="today-greeting" maxFontSizeMultiplier={TITLE_MAX_SCALE} numberOfLines={2}>
            {greeting}
          </Text>
        </OfflineTitle>
        <Text style={[text('body'), styles.date]} testID="today-date">
          {date}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  end: { justifyContent: 'flex-end' },
  backdrop: { width: '100%', overflow: 'hidden' },
  date: { fontSize: 15, color: heroDateText, fontFamily: fontFamilyFor('sans', 700) },
  greeting: { fontSize: 44, letterSpacing: -0.4 },
  // Light/dark-theme refresh: a moderate greeting (34 pt, the mockups).
  greetingRefresh: { fontSize: 34, letterSpacing: -0.3 },
  round: {
    width: tapTarget.min,
    height: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: heroButtonFill,
  },
  initials: { fontSize: 15 },
  dot: { position: 'absolute', top: 8, right: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: palette.brand, borderWidth: 2, borderColor: palette.bg },
  pressed: { opacity: pressedOpacity },
});
