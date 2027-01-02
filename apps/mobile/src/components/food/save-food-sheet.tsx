import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { PerUnit } from '@caltracker/shared';
import { Button, ErrorText, Segment } from '@/components/ui';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { isLargeText, stackWhenLarge, stackedFill } from '@/lib/large-text';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { useKeepInView } from '@/lib/use-keep-in-view';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';
import { useKeyboardHeight } from './shopping-parts';

const UNITS: readonly { value: PerUnit; label: string }[] = [
  { value: 'g', label: 'g' },
  { value: 'ml', label: 'ml' },
];

/**
 * "Log and save" on the one Create form (picture v9, frame 4): "Save to my foods", one question (about how much), the
 * amount box with the number pad already up, g | ml, then "Log and save" and Cancel. The sheet is lifted by the
 * keyboard's height, so the button stays above it on the smallest iPhones. Cancel goes back to the form with nothing lost.
 */
export function SaveFoodSheet({ visible, amount, unit, error, busy, onAmount, onUnit, onSave, onClose, onDismiss }: {
  visible: boolean;
  amount: string;
  unit: PerUnit;
  error: string | null;
  busy: boolean;
  onAmount: (v: string) => void;
  onUnit: (u: PerUnit) => void;
  onSave: () => void;
  onClose: () => void;
  onDismiss?: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const large = isLargeText(fontScale);
  const keyboard = useKeyboardHeight();
  // At the largest text the words above push the amount box under the number pad: scroll it back into view.
  const keep = useKeepInView(keyboard, visible);
  return (
    <BottomSheet visible={visible} onClose={() => !busy && onClose()} onDismiss={onDismiss} sheetTestID="save-food-sheet" bottomPad={{ extra: 12 }} sheetStyle={styles.sheet}>
      <ScrollView ref={keep.ref} onLayout={keep.onViewLayout} style={styles.scroll} contentContainerStyle={[styles.column, { paddingBottom: keyboard }]} keyboardShouldPersistTaps="handled">
        <Text style={[font(800, 19), styles.title]} accessibilityRole="header">
          Save to my foods
        </Text>
        <Text style={[font(500, 14), foodText.muted, styles.lead]}>About how much did you have? A guess is fine. Next time you can log more or less of it.</Text>
        <View testID="save-food-row" onLayout={keep.onBoxLayout} style={[styles.row, stackWhenLarge(large)]}>
          <FoodInput
            testID="save-food-amount"
            accessibilityLabel={`How much you had, in ${unit === 'ml' ? 'millilitres' : 'grams'}`}
            value={amount}
            onChangeText={onAmount}
            autoFocus
            onFocus={keep.reveal}
            placeholder="e.g. 150"
            {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
            wrapStyle={[styles.flex, stackedFill(large)]}
            style={[font(500, 17), styles.input, error ? styles.inputError : null]}
          />
          <View style={large ? styles.unitLarge : styles.unit}>
            <Segment testID="save-food-unit" options={UNITS} value={unit} onChange={onUnit} />
          </View>
        </View>
        {error ? (
          <ErrorText testID="save-food-error" code="custom_food_invalid">
            {error}
          </ErrorText>
        ) : null}
        <Button title={busy ? 'Saving…' : 'Log and save'} onPress={onSave} disabled={busy} testID="save-food-log" />
        {/* Plain words, not underlined (picture v9). */}
        <Pressable
          onPress={onClose}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          hitSlop={4}
          testID="save-food-cancel"
          style={({ pressed }) => [styles.cancel, (pressed || busy) && { opacity: pressedOpacity }]}
        >
          <Text style={font(800, 15.5)}>Cancel</Text>
        </Pressable>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: palette.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 22, paddingHorizontal: 16, maxHeight: '100%' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  cancel: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 10 },
  title: { marginHorizontal: 4 },
  lead: { marginHorizontal: 4, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  input: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: palette.controlEdge, backgroundColor: inputFill, paddingHorizontal: 14 },
  inputError: { borderColor: palette.danger },
  unit: { width: 120 },
  // Full width at the largest text, g and ml two equal halves.
  unitLarge: { alignSelf: 'stretch' },
});
