// Food notes (screen 4, mockup v18) parts: toggle chips, the dashed "+ Add your own" chip with its inline field, the
// weeknight time segment and the footnote card. Sizes from the mockup: chips 36 tall (44 touch), 14 pt, 8 pt gap.
import { cardLevels, colors, shadow } from '@caltracker/design-tokens';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FOOD_NOTE_OWN_LENGTH } from '@caltracker/shared';
import { CheckIcon } from '@/components/food/plan-parts';
import { ThinChevron } from '@/components/food/tab-icons';
import { FoodInput } from '@/components/food/food-input';
import { font } from '@/components/food/food-type';
import { foodNotesCopy } from '@/lib/food-notes-screen';
import { fontFamilyFor } from '@/theme/fonts';
import { inputFill, palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const CHIP_H = 36;
const HIT = (44 - CHIP_H) / 2;

/** One toggle chip. Selected = primary fill, on-primary text and a check (never colour alone). Off = 50% with a reason. */
export function NoteChip({ label, selected, onPress, disabledReason, testID, hint }: { label: string; selected: boolean; onPress: () => void; disabledReason?: string; testID: string; hint?: string }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  const off = disabledReason !== undefined;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      hitSlop={HIT}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={disabledReason ?? hint}
      accessibilityState={{ selected, disabled: off }}
      testID={testID}
      style={({ pressed }) => [
        styles.chip,
        selected ? { backgroundColor: c.primary, borderColor: c.primary } : { backgroundColor: c.card, borderColor: c.line },
        { boxShadow: shadow.sm[scheme] },
        off && styles.off,
        pressed && { opacity: pressedOpacity },
      ]}
    >
      {selected ? <CheckIcon size={14} color={c.onPrimary} /> : null}
      <Text style={[styles.chipText, selected ? { color: c.onPrimary, fontFamily: fontFamilyFor('sans', 800) } : { color: c.text }]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </Pressable>
  );
}

/** The dashed "+ Other" / "+ Add your own" chip and, once tapped, the inline field under the row (Enter adds). */
export function AddOwn({ label, onAdd, onTyped, testID, a11yRow }: { label: string; onAdd: (typed: string) => string | null; /** Every change of the typed text, so Send can add what is typed but not yet confirmed. */ onTyped?: (typed: string) => void; testID: string; a11yRow: string }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const submit = () => {
    if (!typed.trim()) {
      setOpen(false);
      setProblem(null);
      return;
    }
    const err = onAdd(typed);
    setProblem(err);
    if (!err) {
      setTyped('');
      onTyped?.('');
    }
  };
  return (
    <>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        hitSlop={HIT}
        accessibilityRole="button"
        accessibilityLabel={`${label.replace(/^\+\s*/, '')}, ${a11yRow}`}
        accessibilityState={{ expanded: open }}
        testID={testID}
        style={({ pressed }) => [styles.chip, styles.add, { borderColor: c.line }, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={[styles.chipText, { color: c.text2 }]}>{label}</Text>
      </Pressable>
      {open ? (
        <View style={styles.field}>
          <FoodInput
            testID={`${testID}-input`}
            accessibilityLabel={`Type your own, ${a11yRow}`}
            value={typed}
            onChangeText={(t) => {
              setTyped(t);
              onTyped?.(t);
              if (problem) setProblem(null);
            }}
            onBlur={() => {
              if (typed.trim()) submit(); // leaving the field keeps what was typed, like Enter
            }}
            onSubmitEditing={submit}
            submitBehavior="submit"
            returnKeyType="done"
            autoFocus
            maxLength={FOOD_NOTE_OWN_LENGTH}
            style={[font(500, 16), styles.input]}
          />
          <Text style={[font(700, 12), { color: problem ? palette.error : c.text2 }]} testID={`${testID}-help`} accessibilityLiveRegion="polite">
            {problem ?? `${[...typed].length}/${FOOD_NOTE_OWN_LENGTH} characters. Press Enter to add, or just Send.`}
          </Text>
        </View>
      ) : null}
    </>
  );
}

/** Time to cook on a weeknight: three equal options on a darker bordered track, full-strength text. */
export function NoteSegment<T extends number>({ options, value, onChange, label, testIDPrefix }: { options: ReadonlyArray<{ value: T; label: string }>; value: T | null; onChange: (v: T) => void; label: string; testIDPrefix: string }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  return (
    <View style={[styles.track, { backgroundColor: c.track, borderColor: c.line }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            testID={`${testIDPrefix}-${o.value}`}
            style={({ pressed }) => [styles.option, on && { backgroundColor: c.card, borderColor: c.text }, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[styles.optionText, { color: c.text }, on && { fontFamily: fontFamilyFor('sans', 800) }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The footnote card ("Only you and Coach Maya see this…"). */
export function NoteCard({ children, testID }: { children: string; testID?: string }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  return (
    <View style={[styles.note, { backgroundColor: c.card, borderColor: cardLevels[scheme].edge, boxShadow: shadow.md[scheme] }]} testID={testID}>
      <Text style={[font(700, 14), { color: c.text }]}>{children}</Text>
    </View>
  );
}

/**
 * The Food tab's one-line card under Today's plan while the client has sent no food notes (MJ, 20 Dec, Q1; never above
 * Next up). Pair it with useFoodNotesSent and show it only when that is false. Not drawn yet (mockup v19).
 */
export function FoodNotesPrompt({ coachName, onPress }: { coachName: string | null; onPress: () => void }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  const label = foodNotesCopy(coachName).prompt;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens Food notes"
      testID="food-notes-prompt"
      ph-label="food_notes_prompt"
      style={({ pressed }) => [styles.prompt, { backgroundColor: c.card, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] }, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[font(700, 14), { color: c.text }, styles.promptText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </Text>
      <ThinChevron size={18} color={c.text2} />
    </Pressable>
  );
}

export const noteStyles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

const styles = StyleSheet.create({
  chip: { minHeight: CHIP_H, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  // flexShrink: a long item of your own (40 characters) wraps inside the chip instead of running off the screen.
  chipText: { fontFamily: fontFamilyFor('sans', 700), fontSize: 14, lineHeight: 18, flexShrink: 1 },
  add: { borderWidth: 1.5, borderStyle: 'dashed', backgroundColor: 'transparent' },
  off: { opacity: 0.5 },
  field: { width: '100%', gap: 4 },
  input: { minHeight: 44, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  track: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: radius.pill, borderWidth: 1 },
  option: { flex: 1, minHeight: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  optionText: { fontFamily: fontFamilyFor('sans', 700), fontSize: 14, lineHeight: 18 },
  prompt: { minHeight: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  promptText: { flex: 1 },
  note: { borderRadius: 16, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 14 },
});
