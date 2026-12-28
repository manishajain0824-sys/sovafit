import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type TextInputProps } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { RECIPE_LIMITS, amountText, parseAmount, servingDisplay, type RecipeTotals } from '@caltracker/shared';
import { SwitchTrack } from '@/components/metrics/parts';
import { Card, Divider, Segment, useScrollLock } from '@/components/ui';
import { dragIndex, dragShift, type RowBox } from '@/lib/drag-reorder';
import { tapHaptic } from '@/lib/log-notifications';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { UNIT_LABEL_MAX_SCALE, lineNumbers, nutritionCells, unitBoxWidth, type EditorLine } from '@/lib/recipe-ingredients';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';
import { CaretIcon, CloseIcon, SearchIcon } from './icons';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** Step 2's list: drag the dots to reorder, change an amount, remove a line, add one. */
export function RecipeIngredients({
  lines,
  onQuantity,
  onRemove,
  onMove,
  onUnit,
  onAdd,
  held,
  typing,
}: {
  lines: readonly EditorLine[];
  /** 0 while the box holds no usable number: Save then asks for an amount. */
  onQuantity: (key: string, quantity: number) => void;
  onRemove: (key: string) => void;
  onMove: (from: number, to: number) => void;
  /** Opens the unit sheet of a line. */
  onUnit: (key: string) => void;
  onAdd: () => void;
  /** True while a handle has the finger, so the page swipe stays off. */
  held: RefObject<boolean>;
  typing: TextInputProps;
}) {
  const [macros, setMacros] = useState(true);
  const full = lines.length >= RECIPE_LIMITS.ingredientsMax;
  const boxes = useRef<RowBox[]>([]);
  const { fontScale } = useWindowDimensions();
  // One width for every row's unit box: as drawn for short units, wider when a unit is longer ("1 medium").
  const unitWidth = useMemo(() => unitBoxWidth(lines.map((l) => servingDisplay(l.servingLabel)), fontScale), [lines, fontScale]);
  const [dragY] = useState(() => new Animated.Value(0));
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragRef = useRef(drag);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const put = useCallback((d: { from: number; to: number } | null) => {
    dragRef.current = d;
    setDrag(d);
  }, []);
  const dragStart = useCallback(
    (index: number) => {
      dragY.setValue(0);
      put({ from: index, to: index });
    },
    [dragY, put],
  );
  const dragMove = useCallback(
    (dy: number) => {
      const d = dragRef.current;
      if (!d) return;
      dragY.setValue(dy);
      const to = dragIndex(boxes.current, d.from, dy);
      if (to === d.to) return;
      tapHaptic();
      put({ from: d.from, to });
    },
    [dragY, put],
  );
  const dragEnd = useCallback(() => {
    const d = dragRef.current;
    put(null);
    dragY.setValue(0);
    if (d && d.to !== d.from) onMoveRef.current(d.from, d.to);
  }, [dragY, put]);
  boxes.current.length = lines.length;

  return (
    <>
      <Pressable
        onPress={onAdd}
        disabled={full}
        accessibilityRole="button"
        accessibilityLabel="Add ingredient, search foods"
        accessibilityState={{ disabled: full }}
        testID="recipe-search-ingredient"
        style={({ pressed }) => [styles.search, (pressed || full) && { opacity: pressedOpacity }]}
      >
        <SearchIcon size={18} />
        <Text style={[font(500, 15), foodText.muted, styles.flex]}>Add ingredient (search foods)</Text>
        <Text style={font(700, 20)} {...hidden}>
          +
        </Text>
      </Pressable>
      <Card variant="l1" style={styles.card} testID="recipe-edit-ingredients">
        <View style={styles.head}>
          <Text style={font(800, 16)} accessibilityRole="header">{`Ingredients (${lines.length})`}</Text>
          <Pressable
            onPress={() => setMacros((v) => !v)}
            accessibilityRole="switch"
            accessibilityLabel="Macros per ingredient"
            accessibilityState={{ checked: macros }}
            testID="recipe-macros-switch"
            style={({ pressed }) => [styles.switch, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(700, 12.5), foodText.muted]}>Macros per ingredient</Text>
            <SwitchTrack on={macros} />
          </Pressable>
        </View>
        <View>
          {lines.map((line, i) => (
            <IngredientRow
              key={line.key}
              line={line}
              index={i}
              count={lines.length}
              macros={macros}
              unitWidth={unitWidth}
              dragging={drag?.from === i}
              dragY={dragY}
              shift={drag ? dragShift(boxes.current, i, drag.from, drag.to) : 0}
              onBox={(box) => (boxes.current[i] = box)}
              onDragStart={dragStart}
              onDragMove={dragMove}
              onDragEnd={dragEnd}
              onMove={onMove}
              onQuantity={onQuantity}
              onUnit={onUnit}
              onRemove={onRemove}
              held={held}
              typing={typing}
            />
          ))}
        </View>
      </Card>
      <Pressable
        onPress={onAdd}
        disabled={full}
        accessibilityRole="button"
        accessibilityLabel="Add ingredient"
        accessibilityState={{ disabled: full }}
        testID="recipe-add-ingredient"
        style={({ pressed }) => [styles.add, (pressed || full) && { opacity: pressedOpacity }]}
      >
        <Text style={[font(800, 15), styles.addText]}>+ Add ingredient</Text>
      </Pressable>
    </>
  );
}

type RowProps = {
  line: EditorLine;
  index: number;
  count: number;
  macros: boolean;
  unitWidth: number;
  dragging: boolean;
  dragY: Animated.Value;
  shift: number;
  onBox: (box: RowBox) => void;
  onDragStart: (index: number) => void;
  onDragMove: (dy: number) => void;
  onDragEnd: () => void;
  onMove: (from: number, to: number) => void;
  onQuantity: (key: string, quantity: number) => void;
  onUnit: (key: string) => void;
  onRemove: (key: string) => void;
  held: RefObject<boolean>;
  typing: TextInputProps;
};

function IngredientRow({ line, index, count, macros, unitWidth, dragging, dragY, shift, onBox, onDragStart, onDragMove, onDragEnd, onMove, onQuantity, onUnit, onRemove, held, typing }: RowProps) {
  const { lift } = useTheme();
  const lockScroll = useScrollLock();
  const latest = useRef({ index, onDragStart, onDragMove, onDragEnd, lockScroll });
  latest.current = { index, onDragStart, onDragMove, onDragEnd, lockScroll };
  // The handle takes the touch at once and does not give it up: neither the page swipe nor the scroll can start from it.
  const active = useRef(false);
  const pan = useMemo(() => {
    const end = () => {
      if (!active.current) return;
      active.current = false;
      held.current = false;
      latest.current.lockScroll(false);
      latest.current.onDragEnd();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        active.current = true;
        held.current = true;
        tapHaptic();
        latest.current.lockScroll(true);
        latest.current.onDragStart(latest.current.index);
      },
      onPanResponderMove: (_e, g) => latest.current.onDragMove(g.dy),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  }, [held]);
  useEffect(
    () => () => {
      if (!active.current) return;
      held.current = false;
      latest.current.lockScroll(false);
    },
    [held],
  );

  const name = line.snapshot.name;
  const numbers = lineNumbers(line);
  const actions = [...(index > 0 ? [{ name: 'up', label: 'Move up' }] : []), ...(index < count - 1 ? [{ name: 'down', label: 'Move down' }] : [])];
  return (
    <Animated.View
      testID="recipe-ingredient"
      onLayout={(e) => onBox({ y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })}
      style={dragging ? [styles.lifted, lift('elevated'), { transform: [{ translateY: dragY }] }] : shift !== 0 ? { transform: [{ translateY: shift }] } : null}
    >
      <Divider edge="top" />
      <View style={styles.row}>
        <View
          {...pan.panHandlers}
          hitSlop={{ left: 14, right: 6 }}
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Move ${name}`}
          accessibilityHint={`Place ${index + 1} of ${count}`}
          accessibilityActions={actions}
          onAccessibilityAction={(e) => onMove(index, index + (e.nativeEvent.actionName === 'up' ? -1 : 1))}
          testID={`recipe-ingredient-drag-${index}`}
          style={styles.handle}
        >
          <DotsIcon />
        </View>
        <View style={styles.flex} accessible accessibilityLabel={macros ? `${name}, ${numbers.spoken}` : name}>
          <Text style={font(800, 13.5)} numberOfLines={2}>
            {name}
            {line.snapshot.brand ? <Text style={font(500, 13.5)}>{` (${line.snapshot.brand})`}</Text> : null}
          </Text>
          {macros ? (
            <Text style={[font(500, 11), foodText.muted]}>
              <Text style={[font(800, 11), styles.kcal]}>{numbers.kcal}</Text>
              {` · ${numbers.macros}`}
            </Text>
          ) : null}
        </View>
        <AmountBox line={line} index={index} onQuantity={onQuantity} typing={typing} />
        <Pressable
          onPress={() => onUnit(line.key)}
          accessibilityRole="button"
          accessibilityLabel={`Unit of ${name}, ${servingDisplay(line.servingLabel)}`}
          testID={`recipe-ingredient-unit-${index}`}
          hitSlop={{ top: 4, bottom: 4 }}
          style={({ pressed }) => [styles.box, styles.unit, { width: unitWidth }, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[font(800, 13), styles.unitText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={UNIT_LABEL_MAX_SCALE}>
            {servingDisplay(line.servingLabel)}
          </Text>
          <CaretIcon size={12} />
        </Pressable>
        <Pressable onPress={() => onRemove(line.key)} accessibilityRole="button" accessibilityLabel={`Remove ${name}`} testID={`recipe-ingredient-remove-${index}`} hitSlop={{ top: 4, bottom: 4, left: 4, right: 12 }} style={({ pressed }) => [styles.x, pressed && { opacity: pressedOpacity }]}>
          <CloseIcon size={12} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

/** The amount: shows what is typed while typing, and the line's own number after it changed elsewhere (the same food added again). */
function AmountBox({ line, index, onQuantity, typing }: { line: EditorLine; index: number; onQuantity: (key: string, quantity: number) => void; typing: TextInputProps }) {
  const [text, setText] = useState(amountText(line.quantity));
  const typed = parseAmount(text) ?? 0;
  const shown = typed === line.quantity ? text : amountText(line.quantity);
  return (
    <FoodInput
      {...typing}
      testID={`recipe-ingredient-qty-${index}`}
      accessibilityLabel={`Amount of ${line.snapshot.name}`}
      value={shown}
      onChangeText={(t) => {
        setText(t);
        onQuantity(line.key, parseAmount(t) ?? 0);
      }}
      selectTextOnFocus
      maxFontSizeMultiplier={1.4}
      hitSlop={{ top: 4, bottom: 4 }}
      {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
      style={[font(800, 13), styles.box, styles.amount]}
    />
  );
}

/** Per serving or the whole recipe: kcal, protein, carbs and fat. */
export function RecipeNutritionCard({ totals }: { totals: RecipeTotals }) {
  const [view, setView] = useState<'serving' | 'total'>('serving');
  return (
    <Card variant="hero" style={styles.nutrition} testID="recipe-edit-totals">
      <View style={styles.head}>
        <Text style={font(800, 16)} accessibilityRole="header">
          Nutrition
        </Text>
        <View style={styles.segment}>
          <Segment
            hug
            testID="recipe-nutrition-view"
            value={view}
            onChange={setView}
            options={[
              { value: 'serving', label: 'Per serving' },
              { value: 'total', label: 'Total' },
            ]}
          />
        </View>
      </View>
      <View style={styles.cells}>
        {nutritionCells(view === 'serving' ? totals.perServing : totals.total).map((c, i) => (
          <View key={c.label} style={styles.cell} accessible accessibilityLabel={`${c.label} ${c.value}`}>
            {i > 0 ? <Divider edge="left" /> : null}
            <Text style={[foodText.title, styles.big]} numberOfLines={1} adjustsFontSizeToFit>
              {c.value}
            </Text>
            <Text style={[font(500, 12.5), foodText.muted]}>{c.label}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Two columns of three dots: the drag handle. */
function DotsIcon() {
  return (
    <Svg width={12} height={18} viewBox="0 0 12 18" {...hidden}>
      {[3, 9, 15].map((y) => [3, 9].map((x) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={1.6} fill={palette.text2} />))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 4, gap: 0 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  switch: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 50, paddingVertical: 6 },
  lifted: { zIndex: 1, backgroundColor: palette.card, borderRadius: 10 },
  handle: { width: 14, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  kcal: { color: palette.copperText },
  box: { minHeight: 36, borderRadius: 10, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, paddingHorizontal: 4, paddingVertical: 0, alignItems: 'center', justifyContent: 'center' },
  amount: { width: 48, textAlign: 'center' },
  unit: { flexDirection: 'row', gap: 3 },
  unitText: { flexShrink: 1 },
  x: { width: 20, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 46, borderRadius: 14, borderWidth: 1.5, borderColor: palette.primary, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  addText: { color: palette.copperText },
  nutrition: { padding: 14, gap: 10 },
  segment: { flexShrink: 1, maxWidth: '100%' },
  cells: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  big: { fontSize: 22, lineHeight: 28, letterSpacing: 0, fontVariant: ['lining-nums'] },
});
