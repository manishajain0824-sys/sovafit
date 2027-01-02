import { selectionProps } from '../../theme/selection';
import { useEffect, useState } from 'react';
import Svg, { Rect } from 'react-native-svg';
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SHOPPING_LIMITS, addItemsSuggestions, listNameProblem, removeRecipeText, type AddItemChip, type AddedRecipe } from '@caltracker/shared';
import { tapTarget } from '@caltracker/design-tokens';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button, ErrorText, TextField } from '@/components/ui';
import type { ShoppingRow } from '@/lib/shopping-logic';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { AddMark, CloseIcon, SearchIcon, TickMark } from './icons';

// Shopping list (screen 6, mockup v19): the list chips, the ticked rows and the sheets (Add items, list name, item amount, recipes in a line).

const HIT = { top: 4, bottom: 4, left: 2, right: 2 };

/** A drawn dashed outline (mockup: 1.5 pt line, 3.3 pt dashes, 1.7 pt gaps); iOS's own dashed border is coarser. */
function DashedOutline({ radius }: { radius: number }) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} accessibilityElementsHidden importantForAccessibility="no">
      {box.w > 0 ? (
        <Svg width={box.w} height={box.h}>
          <Rect x={0.75} y={0.75} width={box.w - 1.5} height={box.h - 1.5} rx={radius} ry={radius} fill="none" stroke={palette.line} strokeWidth={1.5} strokeDasharray="3.3 1.7" />
        </Svg>
      ) : null}
    </View>
  );
}

/** A list chip: on (primary fill and a tick), plain, or the dashed "New list" add chip. */
export function ListChip({ label, on = false, add = false, onPress, onLongPress, testID, hint }: { label: string; on?: boolean; add?: boolean; onPress: () => void; onLongPress?: () => void; testID: string; hint?: string }) {
  const { lift } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={HIT}
      accessibilityRole="button"
      accessibilityState={add ? undefined : { selected: on }}
      accessibilityHint={hint}
      testID={testID}
      style={({ pressed }) => [styles.chip, add ? styles.chipAdd : on ? styles.chipOn : [styles.chipOff, lift('outline')], pressed && { opacity: pressedOpacity }]}
    >
      {add ? <DashedOutline radius={18} /> : null}
      {on ? <TickMark size={14} color={palette.onPrimary} /> : add ? <AddMark size={14} color={palette.text2} /> : null}
      <Text style={[font(on ? 800 : 700, 14), on ? styles.onPrimary : add ? foodText.muted : null]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The dashed "+ Add an item" row. */
export function AddItemRow({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      testID="shopping-add-item"
      style={({ pressed }) => [styles.addRow, disabled && styles.half, pressed && { opacity: pressedOpacity }]}
    >
      <DashedOutline radius={16} />
      <AddMark size={20} color={palette.text2} />
      <Text style={[font(700, 15), foodText.muted]}>Add an item</Text>
    </Pressable>
  );
}

function TickBox({ on }: { on: boolean }) {
  return <View style={[styles.box, on && styles.boxOn]}>{on ? <TickMark size={16} color={palette.onSuccess} /> : null}</View>;
}

/** One line: tick box, name and where it comes from, amount. Plan lines tick on a tap anywhere; own items and lines with an added recipe open their sheet from the text. */
export function ShoppingRowView({
  row,
  first,
  onToggle,
  onOpen,
  wrap = false,
  large = false,
}: {
  row: ShoppingRow;
  first: boolean;
  onToggle: () => void;
  onOpen?: () => void;
  /** At large text names are never cut, and the amount goes on its own line. */
  wrap?: boolean;
  large?: boolean;
}) {
  const amount = row.amount ? <Text style={row.checked ? [font(500, 13), styles.got] : font(700, 15)}>{row.amount}</Text> : null;
  const stacked = wrap && large;
  const got = row.checked;
  const label = `${row.name}${row.amount ? `, ${row.amount}` : ''}`;
  const text = (
    <>
      <View style={styles.flex}>
        <Text style={[font(700, 15), got && styles.got]} numberOfLines={wrap ? undefined : 2}>
          {row.name}
        </Text>
        {!got ? (
          <Text style={[font(500, 13), foodText.muted, { marginTop: 5 }]} numberOfLines={wrap ? undefined : 1}>
            {row.sub}
          </Text>
        ) : null}
        {stacked ? amount : null}
      </View>
      {stacked ? null : amount}
    </>
  );
  const testID = `shopping-row-${row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  if (!onOpen) {
    return (
      <>
        {first ? null : <View style={styles.hair} />}
        <Pressable onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: got }} accessibilityLabel={label} accessibilityHint={row.sub} testID={testID} style={({ pressed }) => [styles.row, pressed && { opacity: pressedOpacity }]}>
          <TickBox on={got} />
          {text}
        </Pressable>
      </>
    );
  }
  return (
    <>
    {first ? null : <View style={styles.hair} />}
    <View style={[styles.row, styles.rowSplit]} testID={testID}>
      <Pressable onPress={onToggle} hitSlop={{ top: 9, bottom: 9, left: 14, right: 0 }} accessibilityRole="checkbox" accessibilityState={{ checked: got }} accessibilityLabel={label} testID={`${testID}-tick`} style={({ pressed }) => [styles.tickHit, pressed && { opacity: pressedOpacity }]}>
        <TickBox on={got} />
      </Pressable>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${label}. ${row.own ? 'Added by you' : row.sub}`} accessibilityHint={row.own ? 'Set the amount or remove it' : undefined} testID={`${testID}-open`} style={({ pressed }) => [styles.rowBody, pressed && { opacity: pressedOpacity }]}>
        {text}
      </Pressable>
    </View>
    </>
  );
}

/** Sheet frame: grab bar, title (and a line under it) with the round close button. */
/**
 * The keyboard's height while it is up. The sheet sits on the bottom of a full-screen transparent modal, so padding it by
 * this keeps its fields and button above the keyboard (React Native's KeyboardAvoidingView left it under the keyboard
 * inside the modal on the iOS simulator, 20 Dec).
 */
export function useKeyboardHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setH(e.endCoordinates.height));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return h;
}

function SheetFrame({ visible, onClose, title, sub, testID, children }: { visible: boolean; onClose: () => void; title: string; sub?: string; testID: string; children: React.ReactNode }) {
  const keyboard = useKeyboardHeight();
  return (
    <BottomSheet visible={visible} onClose={onClose} dragToDismiss="handle" sheetTestID={testID} bottomPad={{ extra: 16 }} sheetStyle={styles.sheet}>
      <View style={{ paddingBottom: keyboard }}>
        <View style={styles.grab} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={styles.column}>
          <View style={styles.head}>
            <View style={styles.flex}>
              <Text style={[foodText.title, styles.sheetTitle]} accessibilityRole="header">
                {title}
              </Text>
              {sub ? <Text style={[font(500, 13), foodText.muted]}>{sub}</Text> : null}
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID={`${testID}-close`} style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}>
              <CloseIcon />
            </Pressable>
          </View>
          {children}
        </View>
      </View>
    </BottomSheet>
  );
}

function PickChip({ chip, on, onPress }: { chip: AddItemChip; on: boolean; onPress: () => void }) {
  const { lift } = useTheme();
  // Mockup v19 (MJ, 20 Dec): already on the list, so greyed with a tick and a tap does nothing.
  if (chip.added) {
    return (
      <View style={[styles.chip, styles.chipAdded]} accessible accessibilityLabel={`${chip.name}, already on your list`} accessibilityState={{ disabled: true }} testID={`add-items-chip-${chip.key}`}>
        <TickMark size={14} color={palette.text2} />
        <Text style={[font(700, 14), styles.addedText]}>{chip.name}</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      hitSlop={HIT}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      testID={`add-items-chip-${chip.key}`}
      style={({ pressed }) => [styles.chip, on ? styles.chipOn : [styles.chipOff, lift('outline'), { borderColor: palette.line }], pressed && { opacity: pressedOpacity }]}
    >
      {on ? <TickMark size={14} color={palette.onPrimary} /> : null}
      <Text style={[font(on ? 800 : 700, 14), on && styles.onPrimary]}>{chip.name}</Text>
    </Pressable>
  );
}

/**
 * Add items (MJ, 20 Dec, fifth round): tick several common items, ingredients of the week's recipes or typed names,
 * then add them in one go. Amounts are set on the list afterwards.
 */
export function AddItemsSheet({ visible, recipeNames, onList, onAdd, onClose }: { visible: boolean; recipeNames: readonly string[]; onList: readonly string[]; onAdd: (names: string[]) => Promise<string | null>; onClose: () => void }) {
  const { space } = useTheme();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = addItemsSuggestions(query, recipeNames, onList, typed);
  const isOn = (name: string) => picked.some((p) => p.toLowerCase() === name.toLowerCase());
  const flip = (name: string) => setPicked((ps) => (isOn(name) ? ps.filter((p) => p.toLowerCase() !== name.toLowerCase()) : [...ps, name]));
  const close = () => {
    setQuery('');
    setPicked([]);
    setTyped([]);
    setError(null);
    onClose();
  };
  const addTyped = () => {
    if (!s.typed) return;
    setTyped((t) => [s.typed!.name, ...t]);
    setPicked((ps) => [...ps, s.typed!.name]);
    setQuery('');
  };
  const n = picked.length;
  const add = async () => {
    if (n === 0 || saving) return;
    setSaving(true);
    setError(null);
    const failed = await onAdd(picked);
    setSaving(false);
    if (failed) setError(failed);
    else close();
  };
  return (
    <SheetFrame visible={visible} onClose={close} title="Add items" sub="Tap all the things you need." testID="add-items">
      <View style={styles.search}>
        <SearchIcon />
        <TextInput
          {...selectionProps}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={addTyped}
          placeholder="Search, or type your own"
          placeholderTextColor={palette.text2}
          accessibilityLabel="Search, or type your own"
          autoCorrect={false}
          autoCapitalize="sentences"
          returnKeyType="done"
          maxLength={SHOPPING_LIMITS.itemName}
          testID="add-items-search"
          style={[font(500, 16), styles.searchInput]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search" testID="add-items-clear" style={({ pressed }) => [styles.clear, pressed && { opacity: pressedOpacity }]}>
            <CloseIcon size={14} />
          </Pressable>
        ) : null}
      </View>
      {s.typed ? (
        <View style={styles.chips}>
          <ListChip label={`Add “${s.typed.name}”`} add onPress={addTyped} testID="add-items-typed" />
        </View>
      ) : null}
      {s.common.length ? (
        <>
          <Text style={font(700, 16)} accessibilityRole="header">
            Common items
          </Text>
          <View style={styles.chips}>
            {s.common.map((c) => (
              <PickChip key={c.key} chip={c} on={isOn(c.name)} onPress={() => flip(c.name)} />
            ))}
          </View>
        </>
      ) : null}
      {s.recipes.length ? (
        <>
          <Text style={font(700, 16)} accessibilityRole="header">
            From your recipes
          </Text>
          <View style={styles.chips}>
            {s.recipes.map((c) => (
              <PickChip key={c.key} chip={c} on={isOn(c.name)} onPress={() => flip(c.name)} />
            ))}
          </View>
        </>
      ) : null}
      <View style={{ gap: space[2] }}>
        <Button
          title={saving ? 'Adding…' : n === 0 ? 'Add items' : `Add ${n} ${n === 1 ? 'item' : 'items'}`}
          busy={saving}
          ariaDisabled={n === 0}
          ariaHint={n === 0 ? 'Tap at least one item first.' : undefined}
          onPress={() => void add()}
          testID="add-items-add"
        />
        {error ? (
          <ErrorText code="shopping_list_save_failed" testID="add-items-error">
            {error}
          </ErrorText>
        ) : null}
        <Text style={[font(500, 13), foodText.muted, styles.centre]}>Amounts can be set on the list afterwards.</Text>
      </View>
    </SheetFrame>
  );
}

/** New list / Rename list: a name of 1-40 characters. */
export function ListNameSheet({ mode, start, onSave, onClose }: { mode: 'new' | 'rename' | null; start: string; onSave: (name: string) => Promise<string | null>; onClose: () => void }) {
  return (
    <SheetFrame visible={mode !== null} onClose={onClose} title={mode === 'rename' ? 'Rename list' : 'New list'} testID="list-name">
      {mode ? <NameForm key={`${mode}:${start}`} mode={mode} start={start} onSave={onSave} onClose={onClose} /> : null}
    </SheetFrame>
  );
}

function NameForm({ mode, start, onSave, onClose }: { mode: 'new' | 'rename'; start: string; onSave: (name: string) => Promise<string | null>; onClose: () => void }) {
  const [name, setName] = useState(start);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = listNameProblem(name);
  const save = async () => {
    setTried(true);
    if (problem || saving) return;
    setSaving(true);
    const failed = await onSave(name.trim());
    setSaving(false);
    if (failed) setError(failed);
    else onClose();
  };
  return (
    <>
      <TextField label="List name" value={name} onChangeText={setName} placeholder="Weekend guests" maxLength={SHOPPING_LIMITS.listName} autoFocus returnKeyType="done" onSubmitEditing={() => void save()} testID="list-name-input" style={tried && problem ? listNamePill : [listNamePill, { borderColor: palette.line }]} error={tried && problem ? 'shopping_list_name_invalid' : null} errorText={tried && problem ? problem : undefined} />
      <Button title={saving ? 'Saving…' : mode === 'new' ? 'Make list' : 'Save'} busy={saving} onPress={() => void save()} testID="list-name-save" />
      {error ? (
        <ErrorText code="shopping_list_save_failed" testID="list-name-error">
          {error}
        </ErrorText>
      ) : null}
    </>
  );
}

/** An own item: set its amount ("6", "1 kg") or remove it. */
export function ItemSheet({
  row,
  onSave,
  onRemove,
  onRemoveRecipe,
  onClose,
}: {
  row: ShoppingRow | null;
  onSave: (amount: string) => Promise<string | null>;
  onRemove: () => Promise<string | null>;
  onRemoveRecipe: (recipeId: string) => Promise<string | null>;
  onClose: () => void;
}) {
  return (
    <SheetFrame visible={row !== null} onClose={onClose} title={row?.name ?? ''} sub={row && !row.own ? row.sub : 'Added by you'} testID="shopping-item">
      {!row ? null : row.own ? (
        <ItemForm key={row.key} start={row.amount} onSave={onSave} onRemove={onRemove} onClose={onClose} />
      ) : (
        <RecipesForm key={row.key} added={row.added ?? []} onRemove={onRemoveRecipe} onClose={onClose} />
      )}
    </SheetFrame>
  );
}

/** A line of added recipes has no amount of its own: each recipe can be taken off the list, food and all. */
function RecipesForm({ added, onRemove, onClose }: { added: readonly AddedRecipe[]; onRemove: (recipeId: string) => Promise<string | null>; onClose: () => void }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = async (recipeId: string) => {
    if (removing) return;
    setRemoving(recipeId);
    const failed = await onRemove(recipeId);
    setRemoving(null);
    if (failed) setError(failed);
    else onClose();
  };
  return (
    <>
      {error ? (
        <ErrorText code="shopping_list_save_failed" testID="shopping-item-error">
          {error}
        </ErrorText>
      ) : null}
      {added.map((a) => (
        <Pressable key={a.recipeId} onPress={() => remove(a.recipeId)} accessibilityRole="button" testID="shopping-recipe-remove" style={({ pressed }) => [styles.remove, pressed && { opacity: pressedOpacity }]}>
          <Text style={[font(800, 16), styles.danger, styles.centre]}>{removing === a.recipeId ? 'Removing…' : removeRecipeText(a.name)}</Text>
        </Pressable>
      ))}
    </>
  );
}

function ItemForm({ start, onSave, onRemove, onClose }: { start: string; onSave: (amount: string) => Promise<string | null>; onRemove: () => Promise<string | null>; onClose: () => void }) {
  const [amount, setAmount] = useState(start);
  const [saving, setSaving] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async (what: 'save' | 'remove') => {
    if (saving) return;
    setSaving(what);
    const failed = await (what === 'save' ? onSave(amount) : onRemove());
    setSaving(null);
    if (failed) setError(failed);
    else onClose();
  };
  return (
    <>
      <TextField label="Amount (optional)" value={amount} onChangeText={setAmount} placeholder="6, or 1 kg" maxLength={SHOPPING_LIMITS.amount} returnKeyType="done" onSubmitEditing={() => void go('save')} testID="shopping-item-amount" />
      <Button title={saving === 'save' ? 'Saving…' : 'Save'} busy={saving === 'save'} onPress={() => void go('save')} testID="shopping-item-save" />
      {error ? (
        <ErrorText code="shopping_list_save_failed" testID="shopping-item-error">
          {error}
        </ErrorText>
      ) : null}
      <Pressable onPress={() => void go('remove')} accessibilityRole="button" testID="shopping-item-remove" style={({ pressed }) => [styles.remove, pressed && { opacity: pressedOpacity }]}>
        <Text style={[font(800, 16), styles.danger]}>{saving === 'remove' ? 'Removing…' : 'Remove from list'}</Text>
      </Pressable>
    </>
  );
}

/** Mockup state 2: the name field is a pill with a 1 pt line border, also while it has focus (look-check v21). */
const listNamePill = { borderRadius: 999, paddingHorizontal: 18 } as const;

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  half: { opacity: 0.5 },
  centre: { textAlign: 'center' },
  onPrimary: { color: palette.onPrimary },
  chip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipOff: { backgroundColor: palette.card, borderWidth: 1, borderColor: palette.line },
  chipOn: { backgroundColor: palette.primary, borderWidth: 1, borderColor: palette.primary },
  chipAdded: { borderWidth: 1, borderColor: palette.divider },
  addedText: { color: palette.text2 },
  chipAdd: { borderWidth: 1.5, borderColor: 'transparent' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, borderWidth: 1.5, borderColor: 'transparent', borderRadius: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14, minHeight: 64 },
  rowSplit: { paddingVertical: 0, paddingLeft: 0 },
  rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  tickHit: { minWidth: tapTarget.min, minHeight: 64, paddingLeft: 14, justifyContent: 'center' },
  hair: { height: 1, backgroundColor: palette.divider },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: palette.success, borderColor: palette.success },
  got: { color: palette.text2, textDecorationLine: 'line-through' },
  sheet: { backgroundColor: palette.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, paddingHorizontal: 16 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: palette.line, marginTop: 2, marginBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 999, backgroundColor: inputFill, borderWidth: 1.5, borderColor: palette.line },
  /** 44 pt tap target; the negative margin keeps the icon where the 14 px icon sat. */
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -12 },
  searchInput: { flex: 1, minHeight: 44, color: palette.text, paddingVertical: 0 },
  remove: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  danger: { color: palette.error },
  sheetTitle: { fontSize: 22, lineHeight: 26 },
});
