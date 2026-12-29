import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { amountLabel, foodErrorMessage, servingDisplay, moreExceedsCap, amountStepFor, stepAmountFor } from '@caltracker/shared';
import { FoodCallError, deleteMealItem, fetchMealItems, updateMealItem, type MealItem } from '@/lib/food-items-api';
import { palette, pressedOpacity } from '@/theme/theme';
import { ErrorText } from '@/components/ui';
import { font, foodText } from './food-type';
import { MealItemAmountSheet } from './meal-item-amount-sheet';
import { FoodGroup, FoodSectionLabel, FoodSkeleton } from './food-ui';

const errorText = (e: unknown) => foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal);

/**
 * "1.5 × 1 cup · 120 g", "1 bar (40 g)": the amount in the words of the other food lists (amountLabel: "×" only before a
 * serving that starts with a number), then the grams. Grams are said once (MJ, 23 Dec): a food measured in grams reads
 * "200 g"; a serving that already names its grams ("1 pouch (26g)") is not followed by the same grams again.
 */
export const itemAmountLabel = (i: Pick<MealItem, 'quantity' | 'servingLabel' | 'grams'>): string => {
  const serving = servingDisplay(i.servingLabel);
  if (/^(g|grams?)$/i.test(serving)) return amountLabel({ servingLabel: 'g', quantity: i.quantity });
  const amount = amountLabel({ servingLabel: i.servingLabel, quantity: i.quantity });
  const inBrackets = /\(\s*(\d+(?:\.\d+)?)\s*g\s*\)$/i.exec(serving);
  const grams = Math.round(i.grams);
  return inBrackets && Math.round(Number(inBrackets[1]) * i.quantity) === grams ? amount : `${amount} · ${grams} g`;
};

/**
 * The foods on a meal: name, amount, calories (tap to change the amount), a − / + (half steps; 10 for g and ml) and a delete. Each change goes to the server at once
 * (update_meal_item / delete_meal_item) and the list is read again; `onChanged` lets the screen refresh the day's totals.
 * Renders nothing for a meal with no items (photo and typed meals, and everything a coach logged).
 */
/** + is off when the next step would take the food past the 5,000 g a meal food can hold. */
const moreWouldExceedCap = (i: MealItem): boolean => moreExceedsCap(i.quantity, i.grams, i.servingLabel);

export function MealItems({ mealId, onItems, onChanged, onAdd, reloadKey }: { mealId: string; onItems?: (n: number | null) => void; onChanged?: () => void; onAdd?: () => void; reloadKey?: number }) {
  const [items, setItems] = useState<MealItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const all = await fetchMealItems([mealId]);
      const list = all[mealId] ?? [];
      setItems(list);
      setError(null);
      setLoadFailed(false);
      onItems?.(list.length);
    } catch (e) {
      setItems((v) => v ?? []);
      setError(errorText(e));
      setLoadFailed(true);
      onItems?.(null);
    }
  }, [mealId, onItems]);
  useEffect(() => {
    void load();
  }, [load]);
  // The screen bumps reloadKey when it comes back from "+ Add food", so the food added there shows.
  useEffect(() => {
    if (reloadKey) void load();
  }, [reloadKey, load]);
  // A list that could not be read (offline) is tried again every few seconds, so Save wakes up when the signal returns.
  const [loadFailed, setLoadFailed] = useState(false);
  const failed = loadFailed;
  useEffect(() => {
    if (!failed) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [failed, load]);

  async function run(id: string, change: () => Promise<void>) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      await change();
      await load();
      onChanged?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  // Tap a food to type its exact amount or change its serving (MJ, 19 Dec); −, + and ✕ stay quick steps beside it.
  const [editing, setEditing] = useState<MealItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  // The food whose sheet is open now: a save that fails after its sheet was closed shows its error on the list instead.
  const openId = useRef<string | null>(null);
  function openEditor(i: MealItem) {
    if (busyId || saving) return;
    setEditError(null);
    openId.current = i.id;
    setEditing(i);
  }
  function closeEditor() {
    openId.current = null;
    setEditing(null);
  }
  async function saveEdit(quantity: number, servingLabel: string) {
    if (!editing || saving) return;
    const id = editing.id;
    setSaving(true);
    setEditError(null);
    try {
      await updateMealItem(id, quantity, servingLabel);
      if (openId.current === id) closeEditor();
      await load();
      onChanged?.();
    } catch (e) {
      if (openId.current === id) setEditError(errorText(e));
      else setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  function confirmDelete(i: MealItem) {
    Alert.alert(`Remove ${i.name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void run(i.id, () => deleteMealItem(i.id)) },
    ]);
  }

  if (items === null) return <FoodSkeleton rows={3} testID="meal-items-loading" />;
  if (items.length === 0 && !error) return null;
  return (
    <View style={styles.wrap} testID="meal-items">
      <FoodSectionLabel>Foods</FoodSectionLabel>
      <FoodGroup>
      {items.map((i) => (
        <View key={i.id} style={styles.row} testID={`meal-item-${i.name}`}>
          <Pressable
            testID={`item-edit-${i.name}`}
            onPress={() => openEditor(i)}
            disabled={busyId !== null}
            accessibilityRole="button"
            accessibilityLabel={`${i.name}, ${itemAmountLabel(i)}, ${i.kcal} kcal`}
            accessibilityHint="Change the amount"
            style={({ pressed }) => [styles.flex, styles.name, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={font(700, 16)} numberOfLines={2}>
              {i.name}
            </Text>
            <Text style={[font(500, 13), foodText.muted]}>{itemAmountLabel(i)}</Text>
            <Text style={font(700, 13)}>{`${i.kcal} kcal`}</Text>
          </Pressable>
          <Round label={`Less ${i.name}`} testID={`item-less-${i.name}`} disabled={busyId !== null || i.quantity <= amountStepFor(i.servingLabel)} onPress={() => void run(i.id, () => updateMealItem(i.id, stepAmountFor(i.quantity, -1, i.servingLabel), i.servingLabel))} text="−" />
          <Round label={`More ${i.name}`} testID={`item-more-${i.name}`} disabled={busyId !== null || moreWouldExceedCap(i)} onPress={() => void run(i.id, () => updateMealItem(i.id, stepAmountFor(i.quantity, 1, i.servingLabel), i.servingLabel))} text="+" />
          <Round label={`Remove ${i.name}`} testID={`item-delete-${i.name}`} disabled={busyId !== null} onPress={() => confirmDelete(i)} text="✕" />
        </View>
      ))}
      {onAdd ? (
        <Pressable
          testID="meal-add-food"
          onPress={onAdd}
          disabled={busyId !== null}
          accessibilityRole="button"
          accessibilityLabel="Add food to this meal"
          style={({ pressed }) => [styles.addRow, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[font(700, 16), { color: palette.copperText }]}>+ Add food</Text>
        </Pressable>
      ) : null}
      </FoodGroup>
      {error ? (
        <ErrorText testID="meal-items-error" code="meal_item_failed">
          {error}
        </ErrorText>
      ) : null}
      <MealItemAmountSheet item={editing} busy={saving} error={editError} onSave={(q, label) => void saveEdit(q, label)} onClose={closeEditor} />
    </View>
  );
}

function Round({ text, label, onPress, disabled, testID }: { text: string; label: string; onPress: () => void; disabled: boolean; testID: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} testID={testID} style={({ pressed }) => [styles.round, (pressed || disabled) && { opacity: pressedOpacity }]}>
      <Text style={font(800, 18)}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  flex: { flex: 1 },
  // The whole name block is the tap target, as tall as the row. The padding sits here, not on the row, so it is tappable too.
  name: { alignSelf: 'stretch', justifyContent: 'center', paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 64, paddingHorizontal: 16 },
  addRow: { minHeight: 52, paddingHorizontal: 16, justifyContent: 'center' },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
});
