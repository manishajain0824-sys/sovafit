import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import {
  FILTER_MEALS,
  FILTER_PROTEINS,
  FILTER_BOUNDS,
  FILTER_MACROS,
  NO_RECIPE_FILTERS,
  RECIPE_CATEGORY_LABELS,
  activeFilterCount,
  activeFilterPills,
  clearFilterPill,
  rangeSummary,
  setFilterRange,
  toggleFilterMeal,
  toggleFilterProtein,
  type FilterMacro,
  type FilterProtein,
  type RecipeFilters,
} from '@caltracker/shared';
import { Modal } from '@/components/ui/app-modal';
import { Divider } from '@/components/ui/divider';
import { CloseButton } from '@/components/ui/nav-buttons';
import { chipOffEdge, chipOnEdge, chipOnFill, chipOnPageText, contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';

const matchesLine = (n: number) => `${n} ${n === 1 ? 'recipe matches' : 'recipes match'}`;
const showLabel = (n: number) => `Show ${n} ${n === 1 ? 'recipe' : 'recipes'}`;

function Pill({ label, selected, removable, onPress, testID, accessibilityLabel }: { label: string; selected?: boolean; removable?: boolean; onPress: () => void; testID: string; accessibilityLabel?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      style={({ pressed }) => [styles.pill, selected ? styles.pillOn : styles.pillOff, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[font(700, 13), selected && styles.onText]}>
        {selected ? '✓ ' : ''}
        {label}
        {removable ? ' ×' : ''}
      </Text>
    </Pressable>
  );
}

/**
 * The Filters row of a recipe list (Mockup 8): a Filters button with the count, the quick protein pills (or, once
 * something is picked, the removable active pills), and "N recipes match" with Clear filters. Opens the sheet.
 * `meal` set = the meal is fixed by the screen (Pick your meals): the sheet hides the Meal group and says so.
 */
export function RecipeFilterBar({
  filters,
  onChange,
  matches,
  testIDPrefix = 'recipes-filter',
  meal,
}: {
  filters: RecipeFilters;
  onChange: (f: RecipeFilters) => void;
  /** How many recipes pass the filters, and how many the sheet's "Show N recipes" would show for a draft. */
  matches: (f: RecipeFilters) => number;
  testIDPrefix?: string;
  meal?: string;
}) {
  const [open, setOpen] = useState(false);
  const count = activeFilterCount(filters);
  const pills = activeFilterPills(filters);
  return (
    <View style={styles.bar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} keyboardShouldPersistTaps="handled">
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={count > 0 ? `Filters, ${count} on` : 'Filters'}
          testID={`${testIDPrefix}-open`}
          style={({ pressed }) => [styles.pill, count > 0 ? styles.filterOn : styles.pillOff, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={font(800, 13)}>Filters</Text>
          {count > 0 ? (
            <View style={styles.badge} testID={`${testIDPrefix}-count`}>
              <Text style={[font(800, 11.5), styles.badgeText]}>{count}</Text>
            </View>
          ) : null}
        </Pressable>
        {count === 0
          ? FILTER_PROTEINS.map((p) => <Pill key={p} label={RECIPE_CATEGORY_LABELS[p]} onPress={() => onChange(toggleFilterProtein(filters, p))} testID={`${testIDPrefix}-${p}`} />)
          : pills.map((p) => (
              <Pill key={p.key} label={p.label} selected removable accessibilityLabel={`${p.label}, remove`} onPress={() => onChange(clearFilterPill(filters, p.key))} testID={`${testIDPrefix}-active-${p.key.replace(':', '-')}`} />
            ))}
      </ScrollView>
      {count > 0 ? (
        <View style={styles.results}>
          <Text style={[font(500, 13), foodText.muted]} testID={`${testIDPrefix}-matches`}>
            {matchesLine(matches(filters))}
          </Text>
          <Pressable onPress={() => onChange(NO_RECIPE_FILTERS)} accessibilityRole="button" testID={`${testIDPrefix}-clear`} style={styles.clearLink}>
            <Text style={[font(800, 13), styles.copper]}>Clear filters</Text>
          </Pressable>
        </View>
      ) : null}
      <RecipeFilterSheet
        visible={open}
        filters={filters}
        meal={meal}
        matches={matches}
        testIDPrefix={testIDPrefix}
        onClose={() => setOpen(false)}
        onApply={(f) => {
          onChange(f);
          setOpen(false);
        }}
      />
    </View>
  );
}

/** One number range as Min and Max steppers (each button 44 pt); "Any" until moved. */
function RangeRow({ k, filters, onChange, testIDPrefix }: { k: FilterMacro; filters: RecipeFilters; onChange: (f: RecipeFilters) => void; testIDPrefix: string }) {
  const b = FILTER_BOUNDS[k];
  const r = filters.ranges[k];
  const lo = r.min ?? b.min;
  const hi = r.max ?? b.max;
  const set = (nlo: number, nhi: number) => onChange(setFilterRange(filters, k, nlo, nhi));
  const step = (which: 'min' | 'max', dir: 1 | -1) => {
    if (which === 'min') set(Math.min(Math.max(lo + dir * b.step, b.min), hi), hi);
    else set(lo, Math.max(Math.min(hi + dir * b.step, b.max), lo));
  };
  const active = r.min !== null || r.max !== null;
  const shown = (which: 'min' | 'max') => {
    const v = which === 'min' ? lo : hi;
    const open = which === 'min' ? r.min === null : r.max === null;
    return open ? (which === 'min' ? 'No min' : 'No max') : `${v} ${b.unit}`;
  };
  return (
    <View style={styles.range} testID={`${testIDPrefix}-range-${k}`}>
      <View style={styles.rangeHead}>
        <Text style={[font(700, 15), foodText.muted]}>{b.label}</Text>
        <Text style={[font(800, 15), active && styles.copper]} testID={`${testIDPrefix}-range-${k}-summary`}>
          {rangeSummary(k, r)}
        </Text>
      </View>
      <View style={styles.steppers}>
        {(['min', 'max'] as const).map((which) => (
          <View key={which} style={styles.stepper}>
            <Step label={`Lower ${b.label} ${which}`} glyph="–" disabled={(which === 'min' ? lo : hi) <= (which === 'min' ? b.min : lo)} onPress={() => step(which, -1)} testID={`${testIDPrefix}-range-${k}-${which}-down`} />
            <Text style={[font(700, 14), styles.stepValue]} accessibilityLabel={`${b.label} ${which}: ${shown(which)}`}>
              {shown(which)}
            </Text>
            <Step label={`Raise ${b.label} ${which}`} glyph="+" disabled={(which === 'min' ? lo : hi) >= (which === 'min' ? hi : b.max)} onPress={() => step(which, 1)} testID={`${testIDPrefix}-range-${k}-${which}-up`} />
          </View>
        ))}
      </View>
    </View>
  );
}

const ICONS: Record<FilterProtein, ReactNode> = {
  vegetarian: (
    <>
      <Path d="M4.5 19.5c1-5 4-9 8.5-11.5l3 3C13.5 15.5 9.5 18.5 4.5 19.5z" />
      <Path d="M8.5 15.5l2-2M11 12.5l1.5-1.5" />
      <Path d="M16 8l3.5-3.5M15 6.5l1-3.5M17.5 9l3.5-1" />
    </>
  ),
  chicken: (
    <>
      <Path d="M14.5 3.5c3.3 0 6 2.7 6 6 0 4.2-4.6 6.6-7.7 4.7l-3.3 3.3" />
      <Path d="M14.5 3.5c-3.6 0-6.4 3.9-4.7 7.4L6.5 14.2" />
      <Path d="M6.5 14.2a1.6 1.6 0 1 0-1.9 2.4M9.5 17.5a1.6 1.6 0 1 1-2.4 1.9" />
    </>
  ),
  turkey: (
    <>
      <Path d="M3 13.5h18c0 3.6-4 6-9 6s-9-2.4-9-6z" />
      <Path d="M5.5 13.5C5.5 9.5 8.4 7 12 7s6.5 2.5 6.5 6.5" />
      <Path d="M7.5 7.5 5 4.5M16.5 7.5 19 4.5" />
      <Circle cx={4.6} cy={4} r={1.2} />
      <Circle cx={19.4} cy={4} r={1.2} />
    </>
  ),
  beef: (
    <>
      <Path d="M5.5 6.5C9.5 3.5 18 3.5 19.8 9.5c1.6 5.3-2.3 9.5-7.8 9.5-5.2 0-8.5-2.6-8.5-6.3 0-2.6.6-4.7 2-6.2z" />
      <Circle cx={14} cy={11} r={2.2} />
      <Path d="M7.5 9.5c1-1 2.5-1.6 4-1.6" />
    </>
  ),
  fish: (
    <>
      <Path d="M2.5 12c3.3-4.4 8.8-6.2 13.5-3l4.5-3.5v13L16 15c-4.7 3.2-10.2 1.4-13.5-3z" />
      <Circle cx={7.5} cy={11} r={1} />
      <Path d="M11 9.5c.8 1.6.8 3.4 0 5" />
    </>
  ),
};

/** A protein source as a round tile (v51): line icon in a 56 pt circle, label under it; picked = filled accent circle, 2.5 pt outline and a tick badge. */
function ProteinTile({ p, on, onPress, testID }: { p: FilterProtein; on: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={RECIPE_CATEGORY_LABELS[p]} testID={testID} style={({ pressed }) => [styles.tile, pressed && { opacity: pressedOpacity }]}>
      <View style={[styles.circle, on ? styles.circleOn : styles.circleOff]}>
        <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={on ? palette.onPrimary : palette.text} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
          {ICONS[p]}
        </Svg>
        {on ? (
          <View style={styles.tick}>
            <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={palette.bg} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
              <Path d="M5 12.5l4.5 4.5L19 7.5" />
            </Svg>
          </View>
        ) : null}
      </View>
      <Text style={[font(on ? 800 : 700, 12), !on && { opacity: 0.8 }]}>{RECIPE_CATEGORY_LABELS[p]}</Text>
    </Pressable>
  );
}

function Step({ glyph, label, disabled, onPress, testID }: { glyph: string; label: string; disabled: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      style={({ pressed }) => [styles.step, disabled && { opacity: 0.35 }, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={font(800, 20)}>{glyph}</Text>
    </Pressable>
  );
}

/**
 * The Filter sheet (Mockup 8): pinned header (title, 44 pt ×), scrolling body (Protein source, Meal unless fixed, Per
 * serving), pinned footer (Clear all, Show N recipes). Edits a draft; Show applies it, × drops it.
 */
export function RecipeFilterSheet({
  visible,
  filters,
  meal,
  matches,
  testIDPrefix,
  onClose,
  onApply,
}: {
  visible: boolean;
  filters: RecipeFilters;
  meal?: string;
  matches: (f: RecipeFilters) => number;
  testIDPrefix: string;
  onClose: () => void;
  onApply: (f: RecipeFilters) => void;
}) {
  const { text, space, sheetTitle } = useTheme();
  const [draft, setDraft] = useState(filters);
  useEffect(() => {
    if (visible) setDraft(filters);
  }, [visible, filters]);
  const n = matches(draft);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={[styles.column, styles.flex]}>
          <View style={[styles.header, { paddingHorizontal: space[4], paddingVertical: space[3] }]}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID={`${testIDPrefix}-sheet-title`}>
              {meal ? `Filter ${meal.toLowerCase()} recipes` : 'Filter recipes'}
            </Text>
            <CloseButton testID={`${testIDPrefix}-sheet-close`} onPress={onClose} />
          </View>
          <Divider edge="bottom" />
          <ScrollView style={styles.flex} contentContainerStyle={{ paddingHorizontal: space[4], paddingVertical: space[3], gap: space[3] }}>
            {meal ? (
              <Text style={[font(500, 13), foodText.muted]} testID={`${testIDPrefix}-meal-fixed`}>
                Meal is set by the {meal} tab.
              </Text>
            ) : null}
            <Text style={[font(800, 12), foodText.muted, styles.caps]}>Protein source</Text>
            <View style={styles.tiles}>
              {FILTER_PROTEINS.map((p) => (
                <ProteinTile key={p} p={p} on={draft.proteins.includes(p)} onPress={() => setDraft(toggleFilterProtein(draft, p))} testID={`${testIDPrefix}-sheet-${p}`} />
              ))}
            </View>
            {meal ? null : (
              <>
                <Text style={[font(800, 12), foodText.muted, styles.caps]}>Meal</Text>
                <View style={styles.wrap}>
                  {FILTER_MEALS.map((m) => (
                    <Pill key={m} label={RECIPE_CATEGORY_LABELS[m]} selected={draft.meals.includes(m)} onPress={() => setDraft(toggleFilterMeal(draft, m))} testID={`${testIDPrefix}-sheet-${m}`} />
                  ))}
                </View>
              </>
            )}
            <Text style={[font(800, 12), foodText.muted, styles.caps]}>Per serving</Text>
            {FILTER_MACROS.map((k) => (
              <RangeRow key={k} k={k} filters={draft} onChange={setDraft} testIDPrefix={testIDPrefix} />
            ))}
          </ScrollView>
          <View style={[styles.footer, { padding: space[4] }]}>
            <Divider edge="top" />
            <Pressable onPress={() => setDraft(NO_RECIPE_FILTERS)} accessibilityRole="button" testID={`${testIDPrefix}-sheet-clear`} style={({ pressed }) => [styles.clearAll, pressed && { opacity: pressedOpacity }]}>
              <Text style={[font(800, 15), styles.copper]}>Clear all</Text>
            </Pressable>
            <Pressable
              onPress={() => onApply(draft)}
              accessibilityRole="button"
              testID={`${testIDPrefix}-sheet-show`}
              style={({ pressed }) => [styles.show, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[font(800, 16), styles.showText]}>{showLabel(n)}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 8 },
  tiles: { flexDirection: 'row', justifyContent: 'space-between' },
  tile: { flex: 1, alignItems: 'center', gap: 7, minHeight: tapTarget.min },
  circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  circleOff: { backgroundColor: palette.card, borderWidth: borderWidth.secondaryButton, borderColor: chipOffEdge },
  circleOn: { backgroundColor: chipOnFill, borderWidth: 2.5, borderColor: chipOnEdge, shadowColor: palette.primary, shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  tick: { position: 'absolute', top: -3, right: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: palette.text, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: tapTarget.min, paddingHorizontal: 14, borderRadius: 999, borderWidth: borderWidth.secondaryButton, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pillOff: { backgroundColor: palette.surface, borderColor: chipOffEdge },
  pillOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  filterOn: { backgroundColor: palette.surface, borderColor: palette.brand },
  onText: { color: chipOnPageText },
  badge: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: palette.brand, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: palette.onPrimary },
  results: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  clearLink: { minHeight: tapTarget.min, justifyContent: 'center' },
  copper: { color: palette.copperText },
  caps: { textTransform: 'uppercase', letterSpacing: 0.6 },
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  range: { gap: 8, paddingVertical: 6 },
  rangeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  steppers: { flexDirection: 'row', gap: 12 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepValue: { flex: 1, textAlign: 'center' },
  step: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  clearAll: { minHeight: 48, paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center', borderWidth: borderWidth.secondaryButton, borderColor: chipOffEdge, backgroundColor: palette.surface },
  show: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  showText: { color: palette.onPrimary },
});
