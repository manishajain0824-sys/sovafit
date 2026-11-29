import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { exerciseImageUrl } from '@/lib/exercise-detail-api';
import { palette, pressedOpacity, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { PlaceholderIcon } from './exercise-thumb';

/** The demo's thumbnail on a logging page (approved Logger board): small, so the sets stay on screen. */
export const DEMO_SMALL = 64;

/**
 * The exercise's photo with a play button over it. Tap opens the exercise sheet: photos, steps and Watch demo. On a
 * superset row (approved SS boards) it is smaller and has no play button; its number dot sits beside it (logger-changes board).
 */
export function ExerciseDemo({
  name,
  detail,
  testID,
  onPress,
  label,
  size = DEMO_SMALL,
}: {
  name: string;
  detail: ExerciseDetail | undefined;
  testID: string;
  onPress: () => void;
  /** Its number ("2") on a superset row: no play button, and screen readers hear the tag (it is drawn beside the photo). */
  label?: string | null;
  size?: number;
}) {
  const { radius } = useTheme();
  const first = detail?.imagePaths[0];
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label ? `Exercise ${label}, ${name}. How to do it` : `Play the ${name} demo`}
      style={({ pressed }) => [
        styles.demo,
        { width: size, height: size },
        { borderRadius: radius.input + 2 },
        pressed && { opacity: pressedOpacity },
      ]}
    >
      {first && failed !== first ? (
        <Image source={{ uri: exerciseImageUrl(first) }} style={styles.image} resizeMode="cover" onError={() => setFailed(first)} />
      ) : (
        <PlaceholderIcon />
      )}
      {label ? null : (
        <View style={[styles.play, styles.playSmall]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={[styles.playMark, { fontSize: 14 }]}>▶</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Between the tools: 6 pt, so Note, Swap, + Exercise and ··· fit one line on a 390 pt iPhone at the default text size. */
const TOOLS_GAP = 6;

type ToolIconName = 'note' | 'swap' | 'add' | 'more';

const TOOL_ICON: Record<ToolIconName, string[]> = {
  note: ['M5 4h14v12l-4 4H5z', 'M15 20v-4h4M8.5 9h7M8.5 12.5h5'],
  swap: ['M4 8h14l-3-3M20 16H6l3 3'],
  add: ['M12 5v14M5 12h14'],
  more: [],
};

/** The TH6 icon before a tool's word (decorative; the button's label says it). */
function ToolIcon({ name, color }: { name: ToolIconName; color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      {TOOL_ICON[name].map((d) => (
        <Path key={d} d={d} />
      ))}
      {name === 'more' ? (
        <>
          <Circle cx={5} cy={12} r={1.8} fill={color} stroke="none" />
          <Circle cx={12} cy={12} r={1.8} fill={color} stroke="none" />
          <Circle cx={19} cy={12} r={1.8} fill={color} stroke="none" />
        </>
      ) : null}
    </Svg>
  );
}

/** One chip of the tools row (TH6): at least 44 × 44 pt, an icon, and its word (none for ···). */
export function Tool({
  title,
  label,
  testID,
  dotted,
  icon,
  unavailable,
  onPress,
}: {
  title: string;
  label: string;
  testID: string;
  /** A dashed ring: something is waiting here (the coach added a substitute). */
  dotted?: boolean;
  icon?: ToolIconName;
  /** Why it can't be used now: dimmed, announced as unavailable with the reason; a tap still runs onPress (to say why). */
  unavailable?: string | null;
  onPress: () => void;
}) {
  const { logText: text, radius, space, colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={unavailable ? { disabled: true } : undefined}
      accessibilityHint={unavailable ?? undefined}
      hitSlop={4}
      style={({ pressed }) => [
        styles.tool,
        { borderRadius: radius.pill, paddingHorizontal: icon === 'more' ? 0 : space[3], gap: 6 },
        dotted && styles.dotted,
        unavailable ? styles.unavailable : null,
        pressed && { opacity: pressedOpacity },
      ]}
    >
      {icon ? <ToolIcon name={icon} color={colors.text} /> : null}
      {icon === 'more' ? null : <Text style={[text('body'), styles.toolText]}>{title}</Text>}
    </Pressable>
  );
}

/** "+ Exercise": a library exercise for this session only, right after this page (the picker says where). */
export function AddExerciseTool({ idKey, name, unavailable = null, onPress }: { idKey: string; name: string; unavailable?: string | null; onPress: () => void }) {
  return <Tool icon="add" title="Exercise" label={`Add an exercise after ${name}`} testID={`add-exercise-${idKey}`} unavailable={unavailable} onPress={onPress} />;
}

/**
 * Short chips (approved LT1 board): "Note" (when given), "Swap" (dotted when the coach added a substitute; else any
 * exercise), "+ Exercise" (add one after this page) and ··· (more: last time, add set, add drop set, delete set,
 * remove). Screen readers hear the full words.
 */
export function ExerciseTools({
  idKey,
  name,
  coachName,
  hasSubstitute,
  onMessage,
  onSwap,
  onAddExercise,
  addExerciseReason = null,
  onMore,
}: {
  /** "<page>-<exercise>", for test ids. */
  idKey: string;
  name: string;
  /** The coach's first name ("Note for Luca"); null says "your coach". */
  coachName: string | null;
  hasSubstitute: boolean;
  onMessage: (() => void) | null;
  /** Null hides Swap and ··· (read only, while the coach logs). */
  onSwap: (() => void) | null;
  /** Null hides + Exercise (read only). */
  onAddExercise: (() => void) | null;
  /** The session is full: + Exercise dims and says why. */
  addExerciseReason?: string | null;
  onMore: (() => void) | null;
}) {
  if (!onMessage && !onSwap && !onAddExercise && !onMore) return null;
  return (
    <View style={[styles.tools, { gap: TOOLS_GAP }]}>
      {onMessage ? (
        <Tool icon="note" title="Note" label={`Note for ${coachName ?? 'your coach'} about ${name}`} testID={`message-${idKey}`} onPress={onMessage} />
      ) : null}
      {onSwap ? (
        <Tool
          icon="swap"
          title="Swap"
          label={hasSubstitute ? `Substitute available for ${name}` : `Swap ${name}`}
          testID={`swap-${idKey}`}
          dotted={hasSubstitute}
          onPress={onSwap}
        />
      ) : null}
      {onAddExercise ? <AddExerciseTool idKey={idKey} name={name} unavailable={addExerciseReason} onPress={onAddExercise} /> : null}
      {onMore ? <Tool icon="more" title="···" label={`More for ${name}`} testID={`more-${idKey}`} onPress={onMore} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  demo: {
    overflow: 'hidden',
    backgroundColor: palette.surface,
    borderWidth: borderWidth.card,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: StyleSheet.absoluteFill,
  play: { position: 'absolute', backgroundColor: white, alignItems: 'center', justifyContent: 'center' },
  playSmall: { width: 34, height: 34, borderRadius: 17 },
  playMark: { color: palette.ink, marginLeft: 3 },
  tools: { flexDirection: 'row', flexWrap: 'wrap' },
  tool: {
    flexDirection: 'row',
    minWidth: tapTarget.min + 4,
    minHeight: tapTarget.min + 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
  },
  toolText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700), fontSize: 15 },
  unavailable: { opacity: 0.5 },
  dotted: { borderWidth: borderWidth.card, borderStyle: 'dashed', borderColor: palette.line },
  ink: { color: palette.ink },
});
