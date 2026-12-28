// Logger v2: the coach's substitute line, ported from the classic logger's SubstituteStrip (log-pages.tsx) in v2's
// quiet style. "Machine taken? Switch to X ›" before choosing (opens the same "Which one are you doing?" sheet as
// ••• → Swap today); "Instead of <planned>" after switching, with "Switch" until a set is ticked. Rules:
// lib/logger-v2-coach-lines.ts.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { failureSetsParts, type LogExerciseDoc } from '@caltracker/shared';
import { logControls } from '@/lib/coach-watch';
import type { SubstituteModel } from '@/lib/log-flow-model';
import { substituteLine } from '@/lib/logger-v2-coach-lines';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
/** Hidden from screen readers, as the app's other icons (components/ui/icons.tsx). */
const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

function SwapIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
    </Svg>
  );
}

export function SubstituteLine({ sub, idKey, readOnly, onPress }: { sub: SubstituteModel | null; idKey: string; readOnly: boolean; onPress: () => void }) {
  const { logText: text, space, radius } = useTheme();
  const line = substituteLine(sub, logControls(readOnly).substituteSwitch);
  if (!line) return null;
  // At least 44 pt to tap, with room above and below so wrapped text never touches the fill (classic: space[3]).
  const box = [styles.box, { borderRadius: radius.input, paddingHorizontal: space[3], paddingVertical: space[3], gap: space[2], marginTop: space[2] }];
  if (line.kind === 'doing') {
    return (
      <View testID={`substitute-doing-${idKey}`} style={box}>
        <SwapIcon />
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={[text('body'), styles.soft, styles.flex]}
          accessibilityLabel={`Doing the substitute, instead of the planned ${line.insteadOf}`}
        >
          {'Instead of '}
          <Text style={styles.strong}>{line.insteadOf}</Text>
        </Text>
        {line.canSwitch ? (
          <Pressable
            testID={`substitute-switch-${idKey}`}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel="Switch exercise"
            hitSlop={8}
            style={({ pressed }) => [styles.switch, pressed && { opacity: pressedOpacity }]}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.link]}>
              Switch
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
  return (
    <Pressable
      testID={`substitute-strip-${idKey}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Machine taken? Switch to ${line.otherNames}`}
      style={({ pressed }) => [box, pressed && { opacity: pressedOpacity }]}
    >
      <SwapIcon />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.soft, styles.flex]}>
        <Text style={styles.strong}>Machine taken?</Text>
        {' Switch to '}
        <Text style={styles.link}>{line.otherNames}</Text>
        {' ›'}
      </Text>
    </Pressable>
  );
}

/** Auto progression's suggestion, "Suggested 140 lb · ↑ +5 lb", under the Sets card's header. */
export function ProgressionLine({ line, idKey }: { line: string | null; idKey: string }) {
  const { logText: text } = useTheme();
  if (!line) return null;
  return (
    <Text testID={`progression-${idKey}`} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]} accessibilityLabel={`Auto progression: ${line}`}>
      {line}
    </Text>
  );
}

/** "Sets 2 and 3: go to failure." under the Sets card's header (numbers bold, same style as the line above it); none without one. */
export function FailureLine({ sets, idKey }: { sets: LogExerciseDoc['sets']; idKey: string }) {
  const { logText: text } = useTheme();
  const parts = failureSetsParts(sets);
  if (!parts) return null;
  return (
    <Text testID={`failure-sets-${idKey}`} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
      {parts.map((p, i) => (
        <Text key={i} style={p.bold ? styles.strong : undefined}>
          {p.text}
        </Text>
      ))}
    </Text>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', minHeight: tapTarget.min, backgroundColor: palette.fill },
  flex: { flex: 1 },
  soft: { color: palette.text2 },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  link: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700) },
  switch: { minHeight: tapTarget.min - 8, justifyContent: 'center' },
});
