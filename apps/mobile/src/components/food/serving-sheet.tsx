import { useMemo, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { amountLabel, amountText, defaultAmountFor, itemTooLarge, microRows, microText, nutrientsForServings, parseFoodAmount, servingChoices, startingAmount, type LoggableFood } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { Modal } from '@/components/ui/app-modal';
import { CloseButton } from '@/components/ui/nav-buttons';
import type { QuickItem } from '@/lib/quick-add';
import { SERVING_CHIPS, addButtonTitle, mealBoxAt, servingsText, stepServings, type MealBox, type MealBoxAt } from '@/lib/serving-sheet';
import { contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { AmountPicker, AmountStepper } from './amount-picker';
import { font, foodText } from './food-type';
import { FoodChip, FoodGroup, FoodHero, FoodSkeleton } from './food-ui';

/** What a "+" was tapped on: a food (null while its servings are read) or a meal. */
export type ServingTarget =
  | { kind: 'food'; key: string; name: string; food: LoggableFood | null; loadError: string | null; /** The food of the row (the same at every version): what an add's key goes by. */ rowFoodId?: string }
  | { kind: 'meal'; box: MealBox };

type Shared = { mealWord: string; /** "Today" */ dayWord: string; busy: boolean; error: string | null; onClose: () => void };

/**
 * The box every "+" on Add food opens first (MJ, 24 Dec): a food at its serving and amount, or a meal at ½, 1, 2 or any
 * number of servings; the numbers follow, and the button adds. The scrim is a fading sibling behind the sheet, as in
 * log-when-sheet.tsx.
 */
export function ServingSheet({ target, onAddFood, onAddMeal, onRetry, onOneByOne, ...rest }: Shared & {
  target: ServingTarget | null;
  onAddFood: (item: QuickItem) => void;
  onAddMeal: (at: MealBoxAt) => void;
  onRetry: () => void;
  onOneByOne: () => void;
}) {
  return (
    <Modal visible={target !== null} transparent animationType="fade" onRequestClose={rest.onClose}>
      {target?.kind === 'food' ? (
        <FoodBox key={`${target.key}|${target.food?.versionId ?? ''}`} name={target.name} food={target.food} loadError={target.loadError} onAdd={onAddFood} onRetry={onRetry} {...rest} />
      ) : target ? (
        <MealServings key={target.box.key} box={target.box} onAdd={onAddMeal} onOneByOne={onOneByOne} {...rest} />
      ) : null}
    </Modal>
  );
}

function Frame({ title, spoken, sub, onClose, error, button, children }: { title: string; /** What the box is for, read with the title. */ spoken: string; sub: string | null; onClose: () => void; error: string | null; button: ReactNode; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="serving-sheet-backdrop" />
      <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]} accessibilityViewIsModal onAccessibilityEscape={onClose} testID="serving-sheet">
        <View style={styles.grab} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={[styles.column, styles.header]}>
          <View style={styles.flex}>
            <Text style={font(800, 20)} accessibilityRole="header" accessibilityLabel={`${title}. ${spoken}`} numberOfLines={2}>
              {title}
            </Text>
            {sub ? <Text style={[font(500, 14), foodText.muted]}>{sub}</Text> : null}
          </View>
          <CloseButton testID="serving-sheet-close" onPress={onClose} />
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={[styles.column, styles.body]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        <View style={[styles.column, styles.foot]}>
          {error ? (
            <ErrorText testID="serving-sheet-error" code="food_add_failed">
              {error}
            </ErrorText>
          ) : null}
          {button}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

export function FoodBox({ name, food, loadError, mealWord, dayWord, busy, error, onAdd, onRetry, onClose }: Shared & { name: string; food: LoggableFood | null; loadError: string | null; onAdd: (item: QuickItem) => void; onRetry: () => void }) {
  const choices = useMemo(() => (food ? servingChoices(food.snapshot.servings) : []), [food]);
  const [start] = useState(() => {
    const s = startingAmount(choices, food?.last);
    return s.servingLabel ? { label: s.servingLabel, text: amountText(s.quantity) } : { label: choices[0]?.label ?? '', text: amountText(defaultAmountFor(choices[0]?.label ?? '')) };
  });
  const [label, setLabel] = useState(start.label);
  const [text, setText] = useState(start.text);
  const serving = choices.find((c) => c.label === label) ?? choices[0];
  const quantity = serving ? parseFoodAmount(text, serving.grams) : null;
  const shown = food && serving && quantity !== null ? nutrientsForServings(food.snapshot, serving, quantity) : null;
  const tooLarge = !!shown && itemTooLarge(shown.kcal);
  return (
    <Frame
      title={name}
      spoken={`Adding to ${mealWord}, ${dayWord}`}
      sub={food?.snapshot.brand ?? null}
      onClose={onClose}
      error={tooLarge ? "That's more than one item can hold (over 10,000 kcal). Try a smaller amount." : error}
      button={
        <Button
          title={busy ? 'Adding…' : `Add to ${mealWord}`}
          testID="serving-sheet-add"
          disabled={!shown || tooLarge || busy}
          onPress={() => food && serving && quantity !== null && onAdd({ versionId: food.versionId, servingLabel: serving.label, quantity })}
        />
      }
    >
      {loadError ? (
        <>
          <ErrorText testID="serving-sheet-load-error" code="food_open_failed">
            {loadError}
          </ErrorText>
          <Button title="Try again" onPress={onRetry} testID="serving-sheet-retry" />
        </>
      ) : !food || !serving ? (
        <FoodSkeleton rows={3} testID="serving-sheet-loading" />
      ) : (
        <>
          <FoodHero style={styles.hero}>
            <Text style={[font(800, 28), styles.numbers]} testID="serving-sheet-kcal" accessibilityLiveRegion="polite">
              {shown ? `${shown.kcal} kcal` : '— kcal'}
            </Text>
            <View style={styles.macros}>
              {([['Protein', shown?.protein], ['Carbs', shown?.carbs], ['Fat', shown?.fat]] as const).map(([l, v]) => (
                <View key={l}>
                  <Text style={[font(800, 17), styles.numbers]}>{v === undefined ? '—' : `${v} g`}</Text>
                  <Text style={[font(500, 13), foodText.muted]}>{l}</Text>
                </View>
              ))}
            </View>
          </FoodHero>
          <AmountPicker
            oneHeading
            choices={choices}
            serving={serving}
            onServing={(s) => {
              setLabel(s.label);
              setText(amountText(defaultAmountFor(s.label)));
            }}
            quantityText={text}
            onQuantityText={setText}
            quantity={quantity}
          />
          {shown ? (
            <FoodGroup testID="serving-sheet-micros">
              {microRows(shown, true).map((r) => (
                <View key={r.key} style={styles.line}>
                  <Text style={font(500, 15)}>{r.label}</Text>
                  <Text style={[font(700, 15), styles.numbers]}>{r.known ? microText(r.value, r.unit) : '—'}</Text>
                </View>
              ))}
            </FoodGroup>
          ) : null}
        </>
      )}
    </Frame>
  );
}

export function MealServings({ box, dayWord, mealWord, busy, error, onAdd, onOneByOne, onClose }: Shared & { box: MealBox; onAdd: (at: MealBoxAt) => void; onOneByOne: () => void }) {
  const [text, setText] = useState(() => amountText(box.servings));
  const at = mealBoxAt(box, text);
  const n = box.items.length;
  return (
    <Frame
      title={box.title}
      spoken={`Adding to ${mealWord}, ${dayWord}`}
      sub={box.sub || null}
      onClose={onClose}
      error={error}
      button={<Button title={busy ? 'Adding…' : addButtonTitle(n, mealWord)} testID="serving-sheet-add" disabled={at.problem !== null || busy} onPress={() => onAdd(at)} />}
    >
      <FoodHero style={styles.hero}>
        <Text style={[font(800, 28), styles.numbers]} testID="serving-sheet-kcal" accessibilityLiveRegion="polite">
          {at.kcal === null ? '— kcal' : `${at.kcal} kcal`}
        </Text>
        <Text style={[font(500, 14), foodText.muted]}>{`${at.servings === null ? '' : `for ${servingsText(at.servings)} · `}Adding to ${mealWord} · ${dayWord}`}</Text>
      </FoodHero>
      <Text style={foodText.overline} accessibilityRole="header">
        Servings
      </Text>
      <View style={styles.chips}>
        {SERVING_CHIPS.map((c) => (
          <FoodChip key={c.text} label={c.label} accessibilityLabel={servingsText(Number(c.text))} selected={at.servings === Number(c.text)} onPress={() => setText(c.text)} testID={`servings-${c.text}`} />
        ))}
      </View>
      <AmountStepper label="Servings" value={text} onChange={setText} onStep={(d) => setText(stepServings(text, d))} />
      {at.problem ? (
        <Text style={[font(500, 13), foodText.muted]} accessibilityLiveRegion="polite" testID="servings-problem">
          {at.problem}
        </Text>
      ) : null}
      {n > 0 ? (
        <View>
          <Text style={foodText.overline} accessibilityRole="header">
            In this meal
          </Text>
          {box.items.map((i, k) => (
            <View key={i.id}>
              {k > 0 ? <View style={styles.rule} /> : null}
              <View style={styles.food}>
                <Text style={[font(500, 15), styles.flex]} numberOfLines={2}>{i.name}</Text>
                <Text style={[font(500, 14), foodText.muted, styles.numbers]}>{amountLabel(at.foods[k] ?? i)}</Text>
              </View>
            </View>
          ))}
          {box.card ? (
            <Pressable onPress={onOneByOne} disabled={busy} accessibilityRole="button" testID="serving-sheet-one-by-one" style={({ pressed }) => [styles.link, pressed && { opacity: pressedOpacity }]}>
              <Text style={[font(800, 15), { color: palette.copperText }]}>Choose foods one by one ›</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Frame>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: palette.scrim, justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', backgroundColor: sheetFill, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 12, paddingHorizontal: 16 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 8 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 12, paddingVertical: 12 },
  foot: { gap: 10 },
  hero: { padding: 14, gap: 6 },
  numbers: { fontVariant: ['lining-nums', 'tabular-nums'] },
  macros: { flexDirection: 'row', gap: 28 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  food: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: palette.divider },
  link: { minHeight: 44, justifyContent: 'center' },
});
