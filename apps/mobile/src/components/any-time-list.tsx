// The Workouts tab's "Any time" list: workouts the coach shared with no day. Under the day's workout, above "Coming up";
// nothing at all when there are none. A tap opens the Preview (Start is there), or goes back into the one in progress.
// Drawn in the approved "Share without a day" picture (part 4); the rows are Coming up's row without the date.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import type { AnyTimeRowView } from '@/lib/any-time-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { tapTarget } from '@caltracker/design-tokens';

export function AnyTimeList({ rows, onOpen }: { rows: readonly AnyTimeRowView[]; onOpen: (row: AnyTimeRowView) => void }) {
  const { text, space } = useTheme();
  if (rows.length === 0) return null;
  return (
    <View testID="any-time-list" style={{ gap: space[2] }}>
      <View>
        <Text style={text('sectionHeading')} accessibilityRole="header">
          Any time
        </Text>
        <Text style={[text('caption'), styles.muted]}>From your coach. Do them as often as you like.</Text>
      </View>
      {rows.map((row) => (
        <Pressable
          key={row.id}
          testID={`any-time-${row.id}`}
          onPress={() => onOpen(row)}
          accessibilityRole="button"
          accessibilityLabel={[row.name, row.meta, row.statusText?.replace('✓ ', '')].filter(Boolean).join(', ')}
          accessibilityHint={row.logId ? 'Goes back into the workout in progress' : 'Opens the preview'}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Card variant="row" style={[styles.row, { paddingHorizontal: space[3.5], paddingVertical: space[2], gap: space[3] }]}>
            <View style={styles.flex}>
              <Text style={text('sectionHeading')}>{row.name}</Text>
              <Text style={text('caption')}>{row.meta}</Text>
              {row.statusText ? (
                <Text testID={`any-time-status-${row.id}`} style={[text('caption'), styles.bold, row.tone === 'done' && styles.done]}>
                  {row.statusText}
                </Text>
              ) : null}
            </View>
            <ChevronIcon size={18} />
          </Card>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { minHeight: tapTarget.min + 16 },
  muted: { color: palette.text2 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  done: { color: palette.successText },
  pressed: { opacity: pressedOpacity },
});
