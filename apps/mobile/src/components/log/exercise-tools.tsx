import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { exerciseImageUrl } from '@/lib/exercise-detail-api';
import { palette, pressedOpacity, white } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { PlaceholderIcon } from './exercise-thumb';
import { useLogLayout } from '@/lib/log-layout';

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
  // The coach's own small picture if there is one, else the library's; one that fails falls back, then the placeholder.
  const coach = detail?.coachPictures?.[0]?.thumbUrl;
  const library = detail?.imagePaths[0] ? exerciseImageUrl(detail.imagePaths[0]) : undefined;
  const [failed, setFailed] = useState<readonly string[]>([]);
  const shown = [coach, library].find((u): u is string => !!u && !failed.includes(u));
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
      {shown ? (
        <Image key={shown} source={{ uri: shown }} style={styles.image} resizeMode="cover" onError={() => setFailed((f) => [...f, shown])} />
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

/** Between the tools: 6 pt. */
const TOOLS_GAP = 6;

type ToolIconName = 'note' | 'swap' | 'add' | 'history';

const TOOL_ICON: Record<ToolIconName, string[]> = {
  note: ['M5 4h14v12l-4 4H5z', 'M15 20v-4h4M8.5 9h7M8.5 12.5h5'],
  swap: ['M4 8h14l-3-3M20 16H6l3 3'],
  add: ['M12 5v14M5 12h14'],
  history: ['M4 12a8 8 0 1 0 2.4-5.7L4 8.5', 'M4 4v4.5h4.5M12 8v4l3 2'],
};

/** The TH6 icon before a tool's word (decorative; the button's label says it). */
function ToolIcon({ name, color }: { name: ToolIconName; color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      {TOOL_ICON[name].map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  );
}

/**
 * One chip of the tools row (TH6): at least 44 × 44 pt, an icon (when `icon` is given), and its word. On a phone the
 * row's chips are words only: Note, Swap, + Exercise and Last time then fit one line from an iPhone SE (375 pt) up.
 */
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
        { borderRadius: radius.pill, paddingHorizontal: icon ? space[3] : space[2.5], gap: 6 },
        dotted && styles.dotted,
        unavailable ? styles.unavailable : null,
        pressed && { opacity: pressedOpacity },
      ]}
    >
      {icon ? <ToolIcon name={icon} color={colors.text} /> : null}
      <Text style={[text('body'), styles.toolText]}>{title}</Text>
    </Pressable>
  );
}

/** "+ Exercise": a library exercise for this session only, right after this page (the picker says where). */
export function AddExerciseTool({
  idKey,
  name,
  unavailable = null,
  icons = true,
  superset = false,
  onPress,
}: {
  idKey: string;
  name: string;
  /** On a superset: it asks "Add to this superset" or "Add after" (VoiceOver hears both). */
  superset?: boolean;
  unavailable?: string | null;
  /** False on a phone's tools row: "+ Exercise" as words, no icon. */
  icons?: boolean;
  onPress: () => void;
}) {
  return (
    <Tool
      icon={icons ? 'add' : undefined}
      title={icons ? 'Exercise' : '+ Exercise'}
      label={superset ? `Add an exercise to ${name} or after it` : `Add an exercise after ${name}`}
      testID={`add-exercise-${idKey}`}
      unavailable={unavailable}
      onPress={onPress}
    />
  );
}

/**
 * Short chips (approved LT1 board; coach advisor, 30 Nov): "Note" (when given), "Swap" (dotted when the coach added a
 * substitute; else any exercise; its sheet also holds Remove exercise), "+ Exercise" (add one after this page) and
 * "Last time" (the whole previous session). No ··· menu: everything it held is on the screen already. Icons on iPad
 * only, so the four fit one line on a phone. Screen readers hear the full words.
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
  onLastTime,
}: {
  /** "<page>-<exercise>", for test ids. */
  idKey: string;
  name: string;
  /** The coach's first name ("Note for Luca"); null says "your coach". */
  coachName: string | null;
  hasSubstitute: boolean;
  onMessage: (() => void) | null;
  /** Null hides Swap (read only, while the coach logs). */
  onSwap: (() => void) | null;
  /** Null hides + Exercise (read only). */
  onAddExercise: (() => void) | null;
  /** The session is full: + Exercise dims and says why. */
  addExerciseReason?: string | null;
  /** "Last time": the previous session's sets. */
  onLastTime: (() => void) | null;
}) {
  const icons = useLogLayout().tablet;
  if (!onMessage && !onSwap && !onAddExercise && !onLastTime) return null;
  return (
    <View style={[styles.tools, { gap: TOOLS_GAP }]}>
      {onMessage ? (
        <Tool icon={icons ? 'note' : undefined} title="Note" label={`Note for ${coachName ?? 'your coach'} about ${name}`} testID={`message-${idKey}`} onPress={onMessage} />
      ) : null}
      {onSwap ? (
        <Tool
          icon={icons ? 'swap' : undefined}
          title="Swap"
          label={hasSubstitute ? `Substitute available for ${name}` : `Swap ${name}`}
          testID={`swap-${idKey}`}
          dotted={hasSubstitute}
          onPress={onSwap}
        />
      ) : null}
      {onAddExercise ? <AddExerciseTool idKey={idKey} name={name} unavailable={addExerciseReason} icons={icons} onPress={onAddExercise} /> : null}
      {onLastTime ? (
        <Tool icon={icons ? 'history' : undefined} title="Last time" label={`Last time for ${name}`} testID={`last-time-${idKey}`} onPress={onLastTime} />
      ) : null}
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
