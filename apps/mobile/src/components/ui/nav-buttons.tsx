import type { ReactNode } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View, type AccessibilityState, type StyleProp, type ViewStyle } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { elevatedFill, palette, pressedOpacity, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { ChevronIcon, CloseIcon } from './icons';

// The app's only two ways out of a screen (Patterns board, 2026-11-19): a grey circle ‹ on pushed pages (iOS
// swipe-back does the same) and a grey circle × on sheets (swipe down does the same). × sits top-left on full-screen
// flows (logging) and top-right on sheets. No "Back", "Close", "Cancel", "OK" or ⌄ text links.

type RoundProps = {
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityState?: AccessibilityState;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

/** The round 44 pt button itself (white with a hairline in the refresh), for a header button that is neither ‹ nor ×. */
export function RoundButton({ onPress, accessibilityLabel, accessibilityState, testID, style, children }: RoundProps & { children: ReactNode }) {
  const { restyled, darkRefresh, colors, lift } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      hitSlop={4}
      // The refreshed Dark: the field edge, 1 px (the divider colour of lift('outline') does not show on a sheet).
      style={({ pressed }) => [styles.round, restyled && styles.roundWhite, lift('outline'), darkRefresh && { borderColor: colors.line }, pressed && styles.pressed, style]}
    >
      <View>{children}</View>
    </Pressable>
  );
}

/**
 * Grey circle ‹ for a pushed page. Goes exactly one step back; when there is nothing to go back to (opened from a
 * link or a notification) it replaces the screen with `fallback`.
 */
export function BackButton({
  fallback = '/today',
  onPress,
  accessibilityLabel = 'Back',
  testID = 'back',
  style,
}: {
  /** Where to go when there is no screen to go back to (default Today). */
  fallback?: Href;
  /** Instead of going back (e.g. to ask first). */
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const router = useRouter();
  return (
    <RoundButton
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={style}
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace(fallback)))}
    >
      <ChevronIcon direction="left" />
    </RoundButton>
  );
}

/** Grey circle × for a sheet (top-right) or a full-screen flow (top-left). */
export function CloseButton({ onPress, accessibilityLabel = 'Close', testID = 'close', style }: Omit<RoundProps, 'accessibilityLabel'> & { accessibilityLabel?: string }) {
  return (
    <RoundButton testID={testID} accessibilityLabel={accessibilityLabel} onPress={onPress} style={style}>
      <CloseIcon size={16} />
    </RoundButton>
  );
}

/** A sheet's top row: the title on the left (it wraps whole words), the grey × on the right. */
export function SheetHeader({
  title,
  onClose,
  closeTestID,
  titleTestID,
  sans = false,
}: {
  title: string;
  onClose: () => void;
  closeTestID: string;
  titleTestID?: string;
  /** Logger v2's sheets: the sans heading style (as its History sheet), not the serif screen title. */
  sans?: boolean;
}) {
  const { text, logText, restyled, sheetTitle } = useTheme();
  return (
    <View style={[styles.header, restyled && styles.headerRefresh]}>
      <Text style={[sans ? logText('sectionHeading') : text('screenTitle'), !sans && sheetTitle(), styles.flex]} accessibilityRole="header" testID={titleTestID} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
        {title}
      </Text>
      <CloseButton testID={closeTestID} onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  flex: { flex: 1, paddingTop: space[1] },
  round: {
    width: tapTarget.min,
    height: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: pressedOpacity },
  // ---- Light/dark-theme refresh: white (dark: elevated charcoal) round buttons with a hairline; sheet titles 24 pt with room before the × ----
  roundWhite: { backgroundColor: elevatedFill },
  headerRefresh: { gap: space[4] },
});
