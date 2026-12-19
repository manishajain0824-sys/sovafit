import { StyleSheet, Text, View } from 'react-native';
import { todayBackdropHeight } from '@/components/today/today-header-layout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { heroDateText, space as SPACE, TITLE_MAX_SCALE } from '@/theme/theme';
import { OfflineTitle } from '@/components/ui';
import { HeaderIcons } from '@/components/today/header-icons';
import { MountainHeader } from '@/components/ui/mountain-header';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';


/** The gap between Today's cards: 10 inside a section; SectionLabel adds the 28 above and 8 below (painter rule 26). */
export const TODAY_GAP = SPACE[2.5];

/**
 * Today's hero (TD1, ui-rules §2.10): our own mountain photo, full bleed behind the greeting and under the status bar,
 * Dark and Light versions. The peak sits a little below the greeting, the photo fades into the page at the bottom,
 * and in Dark a left-side fade keeps the greeting readable. Decorative: VoiceOver skips it. `headerHeight` is
 * TodayHeader's measured height (0 until measured): the photo follows the header and never adds height of its own.
 */
export function TodayBackdrop({ headerHeight = 0 }: { headerHeight?: number }) {
  const topInset = useSafeAreaInsets().top;
  return <MountainHeader height={todayBackdropHeight({ topInset, header: headerHeight, gap: TODAY_GAP })} testID="today-hero" />;
}

/**
 * Today's header (TD1): three round buttons on the right, over the photo: the chat bubble (unread messages count;
 * opens the chat with the coach), the bell (in-app notifications; a dot when something is new) and the profile photo or
 * initials (opens Profile). Under them "Hi <name>" in the serif and the date. `offline`: the grey Offline pill beside the
 * greeting while Today shows the workouts saved on the phone; `updating`: "Updating…" there while Today shows its saved
 * copy and the fresh read is on its way (build 18). `workspaceName` / `onSignOut` are no longer used (kept
 * so Today's call stays as it is). As tall as its content (no fixed minimum: MJ 19 Dec); `onHeight` reports that
 * height so the backdrop can follow it.
 */
export function TodayHeader({
  date,
  greeting,
  offline = false,
  updating = false,
  busy = false,
  onHeight,
}: {
  date: string;
  greeting: string;
  offline?: boolean;
  updating?: boolean;
  /** With `offline`: the pill says "Server busy" (slow server) instead of Offline. */
  busy?: boolean;
  workspaceName?: string;
  onSignOut?: () => void;
  onHeight?: (height: number) => void;
}) {
  const { text, space, restyled } = useTheme();

  return (
    <View style={{ gap: space[3.5] }} onLayout={onHeight ? (e) => onHeight(Math.round(e.nativeEvent.layout.height)) : undefined}>
      <View style={[styles.row, styles.end]}>
        <HeaderIcons idPrefix="today" />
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
  date: { fontSize: 15, color: heroDateText, fontFamily: fontFamilyFor('sans', 700) },
  greeting: { fontSize: 44, letterSpacing: -0.4 },
  // Light/dark-theme refresh: a moderate greeting (34 pt, the mockups).
  greetingRefresh: { fontSize: 34, letterSpacing: -0.3 },
});
