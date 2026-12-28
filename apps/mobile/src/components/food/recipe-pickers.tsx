import { cardLevels, shadow, surface } from '@caltracker/design-tokens';
import { useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORY_GROUPS, RECIPE_CATEGORY_LABELS, type RecipeCategory, type RecipeCategoryGroupKey } from '@caltracker/shared';
import { Card, Divider } from '@/components/ui';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { foodChipStyle } from '@/components/ui/painter-food';
import { numericInputProps } from '@/lib/numeric-keyboard';
import type { EditorLine } from '@/lib/recipe-ingredients';
import { MINUTE_CHOICES, categoryLine, minutesText, stepMinutes, stepServings, tapCategory, typedMinutes, unitChoices } from '@/lib/recipe-pickers';
import { contentMaxWidth, inputFill, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';
import { CaretIcon, ChevronIcon, TickMark as TickIcon } from './icons';
import { useKeyboardHeight } from './shopping-parts';

/** Which sheet is open: a category row's list, servings, a time, or one ingredient's unit. */
export type RecipePicker = { kind: 'category'; group: RecipeCategoryGroupKey } | { kind: 'servings' } | { kind: 'prep' } | { kind: 'cook' } | { kind: 'unit'; key: string };

type Times = { prepMinutes: string; cookMinutes: string };
type Fields = Times & { yieldServings: string; categories: RecipeCategory[] };

/** The box that opens a sheet: its value and a caret ("10 min ⌄"). */
export function PickerBox({ value, spoken, onPress, testID }: { value: string | null; spoken: string; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${spoken}, ${value ?? 'none'}`} testID={testID} style={({ pressed }) => [styles.box, pressed && { opacity: pressedOpacity }]}>
      <Text style={[font(500, 15), styles.flex, value === null && foodText.muted]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value ?? 'None'}
      </Text>
      <CaretIcon />
    </Pressable>
  );
}

/** The Categories card: a row per list with what is picked in it, each opening its sheet. */
export function CategoryRows({ picked, onOpen }: { picked: readonly RecipeCategory[]; onOpen: (group: RecipeCategoryGroupKey) => void }) {
  return (
    <Card variant="l1" style={styles.card} testID="recipe-categories">
      <Text style={[font(800, 16), styles.cardTitle]} accessibilityRole="header">
        Categories
      </Text>
      {RECIPE_CATEGORY_GROUPS.map((g) => {
        const on = g.categories.filter((c) => picked.includes(c)).map((c) => RECIPE_CATEGORY_LABELS[c]);
        return (
          <Pressable
            key={g.key}
            onPress={() => onOpen(g.key)}
            accessibilityRole="button"
            accessibilityLabel={`${g.label}, ${on.length > 0 ? on.join(', ') : 'none'}`}
            testID={`recipe-categories-${g.key}`}
            style={({ pressed }) => [styles.row, pressed && { opacity: pressedOpacity }]}
          >
            <Divider edge="top" />
            <Text style={font(700, 15)}>{g.label}</Text>
            <View style={styles.values}>
              {on.length > 0 ? on.map((label) => <ValueChip key={label} label={label} on />) : <ValueChip label="None" on={false} />}
            </View>
            <ChevronIcon size={16} />
          </Pressable>
        );
      })}
    </Card>
  );
}

function ValueChip({ label, on }: { label: string; on: boolean }) {
  const { scheme } = useTheme();
  return (
    <View style={[styles.value, { boxShadow: shadow.sm[scheme], backgroundColor: on ? palette.primary : surface[scheme].chip, borderColor: on ? palette.primary : cardLevels[scheme].edge }]}>
      <Text style={[font(700, 13), on ? styles.onPrimary : foodText.muted]} maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
    </View>
  );
}

/** The four picker sheets. Changes apply as they are made; Done only closes (a unit closes by itself). */
export function RecipePickerSheet({
  picker,
  fields,
  lines,
  onChange,
  onUnit,
  onClose,
}: {
  picker: RecipePicker | null;
  fields: Fields;
  lines: readonly EditorLine[];
  onChange: (p: Partial<Fields>) => void;
  onUnit: (key: string, servingLabel: string) => void;
  onClose: () => void;
}) {
  const keyboard = useKeyboardHeight();
  return (
    <BottomSheet visible={picker !== null} onClose={onClose} dragToDismiss="handle" sheetTestID="recipe-picker" bottomPad={{ extra: 16 }} sheetStyle={styles.sheet}>
      <View style={[styles.shrink, { paddingBottom: keyboard }]}>
        <View style={styles.grab} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={styles.column}>
          {picker?.kind === 'category' ? (
            <CategorySheet key={picker.group} group={picker.group} picked={fields.categories} onChange={(categories) => onChange({ categories })} />
          ) : picker?.kind === 'servings' ? (
            <>
              <Title>Servings</Title>
              <Amount
                label="Servings it makes"
                value={fields.yieldServings}
                shown={fields.yieldServings}
                kind="decimal"
                onChange={(yieldServings) => onChange({ yieldServings })}
                onStep={(way) => onChange({ yieldServings: stepServings(fields.yieldServings, way) })}
              />
            </>
          ) : picker?.kind === 'prep' ? (
            <TimeSheet title="Prep time" value={fields.prepMinutes} onChange={(prepMinutes) => onChange({ prepMinutes })} />
          ) : picker?.kind === 'cook' ? (
            <TimeSheet title="Cook time" value={fields.cookMinutes} onChange={(cookMinutes) => onChange({ cookMinutes })} />
          ) : picker?.kind === 'unit' ? (
            <UnitSheet
              line={lines.find((l) => l.key === picker.key)}
              onPick={(servingLabel) => {
                onUnit(picker.key, servingLabel);
                onClose();
              }}
            />
          ) : null}
          {picker?.kind === 'unit' ? null : <DoneButton onPress={onClose} />}
        </View>
      </View>
    </BottomSheet>
  );
}

function CategorySheet({ group, picked, onChange }: { group: RecipeCategoryGroupKey; picked: readonly RecipeCategory[]; onChange: (c: RecipeCategory[]) => void }) {
  const [refused, setRefused] = useState(false);
  const list = RECIPE_CATEGORY_GROUPS.find((g) => g.key === group);
  if (!list) return null;
  const tap = (c: RecipeCategory) => {
    const next = tapCategory(picked, c);
    setRefused(next.refused);
    if (next.refused) AccessibilityInfo.announceForAccessibility(categoryLine(picked.length, true));
    else onChange(next.categories);
  };
  return (
    <>
      <Title>{list.label}</Title>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.chips} alwaysBounceVertical={false}>
        {list.categories.map((c) => (
          <SheetChip key={c} label={RECIPE_CATEGORY_LABELS[c]} selected={picked.includes(c)} onPress={() => tap(c)} testID={`recipe-category-${c}`} />
        ))}
      </ScrollView>
      <Text style={[font(500, 13), foodText.muted]} testID="recipe-category-count">
        {categoryLine(picked.length, refused)}
      </Text>
    </>
  );
}

function TimeSheet({ title, value, onChange }: { title: string; value: string; onChange: (minutes: string) => void }) {
  return (
    <>
      <Title>{title}</Title>
      <View style={styles.chips}>
        {['', ...MINUTE_CHOICES].map((m) => (
          <SheetChip key={m} label={minutesText(m) ?? 'None'} selected={value === m} onPress={() => onChange(m)} testID={`recipe-minutes-${m || 'none'}`} />
        ))}
      </View>
      <Amount label={`${title} in minutes`} value={value} shown={value === '' ? '' : `${value} min`} kind="whole" onChange={(t) => onChange(typedMinutes(t))} onStep={(way) => onChange(stepMinutes(value, way))} />
    </>
  );
}

function UnitSheet({ line, onPick }: { line: EditorLine | undefined; onPick: (servingLabel: string) => void }) {
  const { scheme } = useTheme();
  if (!line) return null;
  return (
    <>
      <Title>{line.snapshot.name}</Title>
      <ScrollView style={styles.scroll} alwaysBounceVertical={false}>
        <View style={[styles.units, { borderColor: cardLevels[scheme].edge }]}>
          {unitChoices(line).map((u, i) => (
            <Pressable
              key={u.label}
              onPress={() => onPick(u.label)}
              accessibilityRole="button"
              accessibilityState={{ selected: u.on }}
              accessibilityLabel={u.grams ? `${u.shown}, ${u.grams}` : u.shown}
              testID={`recipe-unit-${u.label}`}
              style={({ pressed }) => [styles.unit, pressed && { opacity: pressedOpacity }]}
            >
              {i > 0 ? <Divider edge="top" /> : null}
              <Text style={[font(700, 16), styles.flex]}>{u.shown}</Text>
              {u.grams ? <Text style={[font(500, 14), foodText.muted]}>{u.grams}</Text> : null}
              {u.on ? <TickIcon size={16} color={palette.primary} /> : null}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </>
  );
}

function Title({ children }: { children: string }) {
  return (
    <Text style={font(800, 18)} accessibilityRole="header" numberOfLines={2}>
      {children}
    </Text>
  );
}

function SheetChip({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID: string }) {
  const { scheme } = useTheme();
  const s = foodChipStyle(selected, scheme);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} testID={testID} style={({ pressed }) => [s.box, pressed && { opacity: pressedOpacity }]}>
      <Text style={[font(700, 14), s.text]} maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
    </Pressable>
  );
}

/** − [ amount ] +. While the box is typed in it holds the bare number; otherwise it reads as drawn ("10 min"). */
function Amount({ label, value, shown, kind, onChange, onStep }: { label: string; value: string; shown: string; kind: 'decimal' | 'whole'; onChange: (text: string) => void; onStep: (way: 1 | -1) => void }) {
  const [typing, setTyping] = useState(false);
  return (
    <View style={styles.stepper}>
      <Pressable onPress={() => onStep(-1)} accessibilityRole="button" accessibilityLabel="Less" testID="recipe-picker-less" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(800, 24)}>−</Text>
      </Pressable>
      <FoodInput
        testID="recipe-picker-input"
        accessibilityLabel={label}
        value={typing ? value : shown}
        placeholder={kind === 'whole' ? 'None' : undefined}
        onChangeText={onChange}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        selectTextOnFocus
        {...numericInputProps(kind, Platform.OS === 'ios' && Platform.isPad)}
        wrapStyle={styles.flex}
        style={[font(800, 22), styles.amount]}
      />
      <Pressable onPress={() => onStep(1)} accessibilityRole="button" accessibilityLabel="More" testID="recipe-picker-more" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(800, 24)}>+</Text>
      </Pressable>
    </View>
  );
}

function DoneButton({ onPress }: { onPress: () => void }) {
  const { scheme } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID="recipe-picker-done" style={({ pressed }) => [styles.done, { boxShadow: shadow.md[scheme] }, pressed && { opacity: pressedOpacity }]}>
      <Text style={[font(800, 17), styles.onPrimary]} maxFontSizeMultiplier={1.4}>
        Done
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  box: { minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, paddingLeft: 12, paddingRight: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  card: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 8, gap: 0 },
  cardTitle: { marginBottom: 10 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  values: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  value: { minHeight: 28, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, justifyContent: 'center' },
  onPrimary: { color: palette.onPrimary },
  sheet: { backgroundColor: sheetFill, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 10, paddingHorizontal: 16, maxHeight: '90%' },
  grab: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 14 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 14, flexShrink: 1 },
  scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -4, paddingHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 4 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  amount: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14, textAlign: 'center' },
  units: { backgroundColor: palette.card, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  unit: { minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  done: { minHeight: 52, borderRadius: 16, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});
