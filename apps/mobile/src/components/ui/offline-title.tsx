import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { SERVER_BUSY, SERVER_BUSY_PILL } from '@/lib/backoff';
import { OFFLINE_PILL_NOTE, OFFLINE_PILL_TEXT, UPDATING_A11Y, UPDATING_TEXT, offlinePillA11y } from '@/lib/offline-pill';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const DOT = 6;

/**
 * A screen's title with the small grey "Offline" pill beside it while the screen shows its saved copy (approved
 * less-text board LT9). Tapping the pill shows one line under the title; tapping again hides it. `children` is the
 * title itself (give it no flex: 1, so the pill sits right after the words). At large text the pill wraps under it.
 * `updating` (build 18): a quiet grey "Updating…" in the same spot while the screen shows its saved copy and the fresh
 * read is on its way; the Offline pill replaces it. Screens that pass it (true or false) keep its space reserved.
 */
export function OfflineTitle({
  offline,
  updating,
  children,
  testID = 'offline-pill',
  busy = false,
}: {
  offline: boolean;
  updating?: boolean;
  children: ReactNode;
  testID?: string;
  /** The server answered slowly (not out of reach): the pill says so instead of Offline. */
  busy?: boolean;
}) {
  const { text, space, radius } = useTheme();
  const [open, setOpen] = useState(false);
  // Back online: the note goes with the pill, and does not reappear open next time.
  useEffect(() => {
    if (!offline) setOpen(false);
  }, [offline]);
  const a11y = offlinePillA11y(open);
  return (
    <View style={{ gap: space[1] }}>
      <View style={[styles.row, { columnGap: space[2.5], rowGap: space[1] }]}>
        {children}
        {offline ? (
          <Pressable
            testID={testID}
            onPress={() => setOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={busy ? SERVER_BUSY_PILL : a11y.label}
            accessibilityHint={a11y.hint}
            accessibilityState={{ expanded: a11y.expanded }}
            hitSlop={{ top: (tapTarget.min - 28) / 2, bottom: (tapTarget.min - 28) / 2, left: space[1], right: space[1] }}
            style={({ pressed }) => [
              styles.pill,
              { borderRadius: radius.pill, paddingHorizontal: space[2.5], gap: space[1] },
              pressed && { opacity: pressedOpacity },
            ]}
          >
            <View style={styles.dot} />
            <Text style={[text('caption'), styles.label]} maxFontSizeMultiplier={1.4}>
              {busy ? SERVER_BUSY_PILL : OFFLINE_PILL_TEXT}
            </Text>
          </Pressable>
        ) : updating !== undefined ? (
          // Always in place on screens that use it (hidden when not updating), so the title row never changes height
          // when it appears or goes.
          <Text
            testID={updating ? 'updating-note' : undefined}
            style={[text('caption'), styles.updating, !updating && styles.hidden]}
            accessibilityLabel={updating ? UPDATING_A11Y : undefined}
            accessibilityElementsHidden={!updating}
            importantForAccessibility={updating ? 'auto' : 'no-hide-descendants'}
            maxFontSizeMultiplier={1.4}
          >
            {UPDATING_TEXT}
          </Text>
        ) : null}
      </View>
      {offline && open ? (
        <Text testID={`${testID}-note`} style={[text('caption'), styles.note]} accessibilityLiveRegion="polite">
          {busy ? SERVER_BUSY : OFFLINE_PILL_NOTE}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', minHeight: 28, backgroundColor: palette.surface },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: palette.text2 },
  label: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  note: { color: palette.text2 },
  // Same height as the pill, so the title doesn't move when one replaces the other.
  updating: { color: palette.text2, minHeight: 28, lineHeight: 28 },
  hidden: { opacity: 0 },
});
