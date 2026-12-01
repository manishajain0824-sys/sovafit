// Logger v2 (behind LOGGER_V2_ENABLED): one calm row of labelled round icon buttons under the strip (owner-approved
// mock-up): How to (?), Swap (⇄), Last time (⟲), Note and + Exercise. Every icon has its word under it, so nothing
// is icon-only and nothing hides behind a "•••" menu.
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { borderWidth } from '@caltracker/design-tokens';
import { isCompact } from '@/lib/logger-v2-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
const RING = 44;
/** iPhone SE (the mock-up's SE size). */
const RING_COMPACT = 40;

type IconName = 'help' | 'swap' | 'history' | 'note' | 'exercise';

const PATHS: Record<IconName, string[]> = {
  help: ['M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.4v.6'],
  swap: ['M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7'],
  history: ['M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5', 'M3.5 3.5v5h5M12 7.5V12l3 2'],
  note: ['M20.5 11.5a8 8 0 0 1-11.7 7.1L4 19.8l1.2-4.4a8 8 0 1 1 15.3-3.9z'],
  exercise: ['M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11'],
};

function Icon({ name, color }: { name: IconName; color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      {name === 'help' ? <Circle cx={12} cy={12} r={9} /> : null}
      {PATHS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
      {name === 'help' ? <Circle cx={12} cy={17.1} r={0.7} fill={color} stroke="none" /> : null}
    </Svg>
  );
}

function IconButton({
  testID,
  icon,
  title,
  label,
  dotted,
  unavailable,
  compact,
  onPress,
}: {
  testID: string;
  icon: IconName;
  title: string;
  label: string;
  /** A dashed ring: something is waiting here (the coach added a substitute to choose from). */
  dotted?: boolean;
  /** Why it can't be used now: dimmed, announced with the reason; a tap still runs onPress (to say why). */
  unavailable?: string | null;
  compact: boolean;
  onPress: () => void;
}) {
  const { logText: text, colors } = useTheme();
  const ring = compact ? RING_COMPACT : RING;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={unavailable ? { disabled: true } : undefined}
      accessibilityHint={unavailable ?? undefined}
      style={({ pressed }) => [styles.button, unavailable ? styles.unavailable : null, pressed && { opacity: pressedOpacity }]}
    >
      <View style={[styles.ring, { width: ring, height: ring, borderRadius: ring / 2 }, dotted && styles.dotted]}>
        <Icon name={icon} color={colors.text} />
      </View>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('caption'), styles.word]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function IconBar({
  name,
  onHowTo,
  onSwap,
  swapDotted,
  onLastTime,
  onNote,
  onAddExercise,
  addExerciseTitle,
  addExerciseReason,
}: {
  /** The exercise's name, for the buttons' spoken labels. */
  name: string;
  onHowTo: () => void;
  /** Swap: the coach's substitutes when there are some (dotted ring), else the library; null hides it (read only). */
  onSwap: (() => void) | null;
  swapDotted: boolean;
  onLastTime: () => void;
  /** Note for the coach; null hides it (read only). */
  onNote: (() => void) | null;
  /** + Exercise (into the superset on a superset page); null hides it (read only). */
  onAddExercise: (() => void) | null;
  /** Its spoken label: "Add an exercise" or "Add an exercise to this superset". */
  addExerciseTitle: string;
  /** The session (or superset) is full: dimmed, saying why. */
  addExerciseReason: string | null;
}) {
  const { space } = useTheme();
  const { width, height } = useWindowDimensions();
  const compact = isCompact(width, height);
  return (
    <View testID="icon-bar" style={[styles.bar, { marginTop: compact ? space[2] : space[3], paddingHorizontal: space[2] }]}>
      <IconButton testID="tool-howto" compact={compact} icon="help" title="How to" label={`How to do ${name}`} onPress={onHowTo} />
      {onSwap ? <IconButton testID="tool-swap" compact={compact} icon="swap" title="Swap" label={`Swap ${name}`} dotted={swapDotted} onPress={onSwap} /> : null}
      <IconButton testID="tool-last-time" compact={compact} icon="history" title="Last time" label={`Last time for ${name}`} onPress={onLastTime} />
      {onNote ? <IconButton testID="tool-note" compact={compact} icon="note" title="Note" label={`Note on ${name}`} onPress={onNote} /> : null}
      {onAddExercise ? (
        <IconButton testID="tool-add-exercise" compact={compact} icon="exercise" title="+ Exercise" label={addExerciseTitle} unavailable={addExerciseReason} onPress={onAddExercise} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-between' },
  button: { minWidth: 60, alignItems: 'center', gap: 4 },
  ring: {
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotted: { borderStyle: 'dashed', borderColor: palette.copperText },
  word: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  unavailable: { opacity: 0.5 },
});
