// Logger v2: the full-screen stopwatch / countdown (MJ, 19 Dec). The tool row is icons only; tapping the stopwatch or the
// timer opens this: a very large time, big start/pause/stop and reset buttons and a big close. The time itself is kept by
// the pages screen (stopwatch) and the set timer, so closing this never stops it.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { Modal } from '@/components/ui/app-modal';
import { Button } from '@/components/ui';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
/** The time's size (pt); it shrinks to fit one line only on very large text. */
export const BIG_TIME_SIZE = 88;

export function BigTimerView({
  visible,
  title,
  time,
  running,
  primaryLabel,
  onPrimary,
  resetLabel = null,
  onReset = null,
  onClose,
  testID,
}: {
  visible: boolean;
  title: string;
  time: string;
  running: boolean;
  primaryLabel: string;
  onPrimary: () => void;
  /** null: no reset button right now. */
  resetLabel?: string | null;
  onReset?: (() => void) | null;
  onClose: () => void;
  testID: string;
}) {
  const { logText: text, space } = useTheme();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView testID={testID} style={styles.fill} edges={['top', 'bottom', 'left', 'right']}>
        <View style={[styles.header, { paddingHorizontal: space[4] }]}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.title]}>
            {title}
          </Text>
          <Pressable
            testID={`${testID}-close`}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            accessibilityHint="The timer keeps running"
            hitSlop={8}
            style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('button'), styles.closeText]}>
              Close
            </Text>
          </Pressable>
        </View>
        <View style={styles.center}>
          <Text
            testID={`${testID}-time`}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.4}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityRole="timer"
            accessibilityLabel={`${title}, ${time}${running ? ', running' : ''}`}
            style={[styles.time, running && styles.timeRunning]}
          >
            {time}
          </Text>
        </View>
        <View style={[styles.actions, { padding: space[4], gap: space[3] }]}>
          <Button testID={`${testID}-primary`} title={primaryLabel} size="logging" onPress={onPrimary} />
          {resetLabel && onReset ? <Button testID={`${testID}-reset`} title={resetLabel} size="logging" variant="secondary" onPress={onReset} /> : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: tapTarget.min + 8 },
  title: { color: palette.text, flexShrink: 1 },
  close: { minWidth: tapTarget.min + 12, minHeight: tapTarget.min + 4, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: palette.copperText },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  time: { width: '100%', textAlign: 'center', fontSize: BIG_TIME_SIZE, lineHeight: BIG_TIME_SIZE * 1.15, color: palette.text, fontFamily: fontFamilyFor('sans', 700), fontVariant: ['tabular-nums'] },
  timeRunning: { color: palette.copperText },
  actions: {},
});
