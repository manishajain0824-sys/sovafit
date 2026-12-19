import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { parseFoodAmount, servingChoices, type ServingOption } from '@caltracker/shared';
import { tapTarget } from '@caltracker/design-tokens';
import { Button, ErrorText } from '@/components/ui';
import { Modal } from '@/components/ui/app-modal';
import { CloseButton } from '@/components/ui/nav-buttons';
import { fetchFoodVersion, type MealItem } from '@/lib/food-items-api';
import { editAmountChoices, editAmountForServing, editAmountSave, editAmountStart, sameServing } from '@/lib/meal-item-amount';
import { contentMaxWidth, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { AmountPicker } from './amount-picker';
import { font, foodText } from './food-type';

/**
 * Change a logged food's amount (MJ, 19 Dec): opened by tapping the food on the meal screen, prefilled with its serving
 * and amount. The food's own servings load from its saved version (a recipe, or a food that can't be read, keeps the one
 * it was logged with). Save sends the new amount and serving; the server works out the grams and nutrients again.
 */
export function MealItemAmountSheet({
  item,
  busy,
  error,
  onSave,
  onClose,
}: {
  item: MealItem | null;
  busy: boolean;
  error: string | null;
  onSave: (quantity: number, servingLabel: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={item !== null} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      {item ? <Editor key={item.id} item={item} busy={busy} error={error} onSave={onSave} onClose={onClose} /> : null}
    </Modal>
  );
}

function Editor({ item, busy, error, onSave, onClose }: { item: MealItem; busy: boolean; error: string | null; onSave: (quantity: number, servingLabel: string) => void; onClose: () => void }) {
  const { text, space, sheetTitle } = useTheme();
  const [servings, setServings] = useState<readonly ServingOption[] | null>(null);
  const versionId = item.versionId;
  useEffect(() => {
    if (!versionId) return;
    let alive = true;
    fetchFoodVersion(versionId, { servingLabel: item.servingLabel, quantity: item.quantity }).then(
      (f) => alive && setServings(servingChoices(f.snapshot.servings)),
      () => undefined, // Offline or gone: the serving it was logged with still works.
    );
    return () => {
      alive = false;
    };
  }, [versionId, item.servingLabel, item.quantity]);

  const choices = useMemo(() => editAmountChoices(item, servings), [item, servings]);
  const start = useMemo(() => editAmountStart(item), [item]);
  const [servingLabel, setServingLabel] = useState(start.servingLabel);
  const [quantityText, setQuantityText] = useState(start.quantityText);
  const serving = choices.find((c) => sameServing(c.label, servingLabel)) ?? choices[0];
  const quantity = parseFoodAmount(quantityText, serving.grams);
  const save = editAmountSave(item, serving, quantityText);

  return (
    <SafeAreaView style={styles.sheet} edges={['top', 'bottom']} testID="meal-item-amount">
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.column, styles.flex]}>
          <View style={[styles.header, { padding: space[4], gap: space[2] }]}>
            <View style={styles.flex}>
              <Text style={[text('screenTitle'), sheetTitle()]} accessibilityRole="header" numberOfLines={2}>
                {item.name}
              </Text>
              {item.brand ? <Text style={[font(500, 13), foodText.muted]}>{item.brand}</Text> : null}
            </View>
            <CloseButton testID="meal-item-amount-close" onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: space[4], gap: space[6] }} keyboardShouldPersistTaps="handled">
            <AmountPicker choices={choices} serving={serving} onServing={(s) => {
                setServingLabel(s.label);
                setQuantityText(editAmountForServing(item, s.label));
              }} quantityText={quantityText} onQuantityText={setQuantityText} quantity={quantity} />
            {error ? (
              <ErrorText testID="meal-item-amount-error" code="meal_item_failed">
                {error}
              </ErrorText>
            ) : null}
            <Button title="Save" testID="meal-item-amount-save" disabled={save === null || busy} busy={busy} onPress={() => save && onSave(save.quantity, save.servingLabel)} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: tapTarget.min },
});
