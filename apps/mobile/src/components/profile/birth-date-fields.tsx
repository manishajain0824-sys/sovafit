import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BirthDateParts, ErrorCode } from '@caltracker/shared';
import { TickIcon } from '@/components/forms/form-icons';
import { TextField } from '@/components/ui';
import { useLargeText } from '@/lib/use-large-text';
import { chipOnEdge, chipOnFill, chipOnText, inputFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// Date of birth (age gate, 8 Dec 2026). Plain number boxes, Day / Month / Year: no native date picker, so this ships
// as an OTA update (the app has no date picker module). Sovafit is for adults 18 and over.

/** Day, month and year boxes under one "Date of birth" heading. The error shows under the row. */
export function BirthDateFields({
  value,
  onChange,
  error,
  errorText,
  hint,
  wrapWhenLarge = false,
  testID = 'dob',
}: {
  value: BirthDateParts;
  onChange: (next: BirthDateParts) => void;
  error?: ErrorCode | null | undefined;
  errorText?: string | undefined;
  hint?: string;
  /** At the largest text sizes, give Year its own row (join consent's drawing). */
  wrapWhenLarge?: boolean;
  testID?: string;
}) {
  const { text, space } = useTheme();
  const large = useLargeText() && wrapWhenLarge;
  const set = (key: keyof BirthDateParts) => (v: string) => onChange({ ...value, [key]: v.replace(/\D/g, '') });
  return (
    <View style={{ gap: space[2] }} testID={testID}>
      <Text style={text('sectionHeading')} accessibilityRole="header">
        Date of birth
      </Text>
      <View style={[styles.row, { gap: space[2] }, large && styles.wrap]}>
        <View style={[styles.small, large && styles.half]}>
          <TextField testID={`${testID}-day`} label="Day" placeholder="DD" keyboardType="number-pad" maxLength={2} value={value.day} onChangeText={set('day')} autoComplete="birthdate-day" />
        </View>
        <View style={[styles.small, large && styles.half]}>
          <TextField testID={`${testID}-month`} label="Month" placeholder="MM" keyboardType="number-pad" maxLength={2} value={value.month} onChangeText={set('month')} autoComplete="birthdate-month" />
        </View>
        <View style={[styles.large, large && styles.ownRow]}>
          <TextField
            testID={`${testID}-year`}
            label="Year"
            placeholder="YYYY"
            keyboardType="number-pad"
            maxLength={4}
            value={value.year}
            onChangeText={set('year')}
            autoComplete="birthdate-year"
            error={error}
            errorText={errorText}
          />
        </View>
      </View>
      {hint ? <Text style={text('caption')}>{hint}</Text> : null}
    </View>
  );
}

/** A tick box with its label beside it ("I'm 18 or older"). */
export function TickBox({ on, onToggle, label, testID }: { on: boolean; onToggle: () => void; label: string; testID: string }) {
  const { text, space, hairline } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tickRow, { gap: space[3] }, pressed && styles.pressed]}
    >
      <View style={[styles.box, on && styles.boxOn, hairline()]}>{on ? <TickIcon size={16} color={chipOnText} /> : null}</View>
      <Text style={[text('body'), styles.tickLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  small: { flex: 1 },
  half: { flexGrow: 1, flexShrink: 1, flexBasis: '40%' },
  large: { flex: 1.5 },
  wrap: { flexWrap: 'wrap' },
  ownRow: { flexGrow: 1, flexShrink: 0, flexBasis: '100%' },
  tickRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  box: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: palette.line,
    backgroundColor: inputFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  tickLabel: { flex: 1 },
  pressed: { opacity: pressedOpacity },
});
