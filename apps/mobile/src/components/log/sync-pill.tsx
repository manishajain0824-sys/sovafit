import { StyleSheet, Text, View } from 'react-native';
import type { SyncStatus } from '@/lib/log-sync';
import { useTheme } from '@/theme/use-theme';
import { statusChipStyle } from '@/components/ui/painter-logger';

/** "Not synced yet" while changes wait to upload; nothing once they have. Ticked sets are safe on the phone either way. */
export function SyncPill({ status }: { status: SyncStatus }) {
  const { text, space, radius, scheme } = useTheme();
  const chip = statusChipStyle(scheme);
  if (status === 'synced') return null;
  return (
    <View
      testID="sync-pill"
      accessibilityRole="text"
      accessibilityLabel="Not synced yet. Your sets are saved on this phone."
      style={[styles.pill, chip.box, { borderRadius: radius.pill, paddingHorizontal: space[3], paddingVertical: space[1] }]}
    >
      <Text style={[text('caption'), chip.text]}>Not synced yet</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Painter G1 `.sync`: fill, divider hairline, text2 label (statusChipStyle).
  pill: { alignSelf: 'center' },
});
