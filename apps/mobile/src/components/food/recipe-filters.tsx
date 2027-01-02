import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { accentSmall, borderWidth, cardLevels, colors, tapTarget, type ThemeName } from '@caltracker/design-tokens';
import {
  FILTER_BOUNDS,
  FILTER_MACROS,
  NO_RECIPE_FILTERS,
  activeFilterCount,
  activeFilterPills,
  clearFilterPill,
  rangeSummary,
  setFilterRange,
  type FilterMacro,
  type RecipeFilters,
} from '@caltracker/shared';
import { Modal } from '@/components/ui/app-modal';
import { Divider } from '@/components/ui/divider';
import { CloseButton } from '@/components/ui/nav-buttons';
import { withPressed } from '@/theme/pressed';
import { chipOnEdge, chipOnFill, chipOnPageText, contentMaxWidth, palette, pressedOpacity, sheetFill, TITLE_MAX_SCALE, tileOnEdge, tileOnFill, tileOnIcon } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { buttonLabelFit } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { filterSectionsFor, FILTER_TILES_PER_ROW, tileRows, type FilterTile } from '@/lib/recipe-filter-sections';
import { FILTER_ICONS } from './recipe-filter-icons';
import { RangeSlider } from './range-slider';
import { font, foodText } from './food-type';

/** Counts and slider values: the sans face with tabular lining numerals, so digits do not jump. */
const nums = { fontVariant: ['tabular-nums', 'lining-nums'] } as const;

const matchesLine = (n: number) => `${n} ${n === 1 ? 'recipe matches' : 'recipes match'}`;
const showLabel = (n: number) => `Show ${n} ${n === 1 ? 'recipe' : 'recipes'}`;

/** An applied filter, removed by a tap. */
function Pill({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: true }}
      accessibilityLabel={`${label}, remove`}
      testID={testID}
      style={({ pressed }) => [styles.pill, styles.pillOn, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[font(700, 13), styles.onText]}>{`${label} ×`}</Text>
    </Pressable>
  );
}

/** The sliders mark on the Filters button. */
function SlidersIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M4 7h8m5 0h3M4 17h3m5 0h8" />
      <Circle cx={14.5} cy={7} r={2.3} />
      <Circle cx={9.5} cy={17} r={2.3} />
    </Svg>
  );
}

/** With a filter on, the Filters button takes the accent edge and a soft wash from its top corner. */
const filtersOnStyle = (scheme: ThemeName) => ({
  borderWidth: 2,
  borderColor: colors[scheme].primary,
  backgroundImage: `linear-gradient(160deg, ${accentSmall[scheme].gradientFrom}, ${accentSmall[scheme].gradientTo} 75%)`,
});

/** The Quick picks box of the sheet: accent edge, soft gradient. */
const quickBoxStyle = (scheme: ThemeName) => ({
  borderWidth: borderWidth.secondaryButton,
  borderColor: cardLevels[scheme].heroBorder,
  backgroundImage: `linear-gradient(165deg, ${accentSmall[scheme].gradientFrom}, ${accentSmall[scheme].gradientTo} 70%)`,
});

/**
 * The search row of a recipe list: the screen's search box (`children`) with the one Filters button beside it; once
 * something is picked, the button shows the count, and under the row come the removable pills and "N recipes match"
 * with Clear filters. Opens the sheet.
 * `meal` set = the meal is fixed by the screen (Pick your meals): the sheet hides the Meal group and says so.
 */
export function RecipeFilterBar({
  filters,
  onChange,
  matches,
  testIDPrefix = 'recipes-filter',
  meal,
  disabled = false,
  children,
}: {
  /** The search box the button sits beside. */
  children: ReactNode;
  filters: RecipeFilters;
  onChange: (f: RecipeFilters) => void;
  /** How many recipes pass the filters, and how many the sheet's "Show N recipes" would show for a draft. */
  matches: (f: RecipeFilters) => number;
  testIDPrefix?: string;
  meal?: string;
  /** Greyed and not tappable (nothing to filter without a connection). */
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { scheme } = useTheme();
  const large = useLargeText();
  const count = activeFilterCount(filters);
  const pills = activeFilterPills(filters);
  return (
    <View style={styles.bar}>
      <View style={[styles.row, large && styles.rowStacked]} testID={`${testIDPrefix}-row`}>
        <View style={!large && styles.flex}>{children}</View>
        <Pressable
          onPress={() => setOpen(true)}
          disabled={disabled}
          accessibilityState={{ disabled }}
          accessibilityRole="button"
          accessibilityLabel={count > 0 ? `Filters, ${count} on` : 'Filters'}
          testID={`${testIDPrefix}-open`}
          style={({ pressed }) => [styles.filterButton, count > 0 && filtersOnStyle(scheme), disabled && styles.off, pressed && { opacity: pressedOpacity }]}
        >
          <SlidersIcon color={colors[scheme].text} />
          <Text style={font(800, 14)}>Filters</Text>
          {count > 0 ? (
            <View style={styles.badge} testID={`${testIDPrefix}-count`}>
              <Text style={[font(800, 11.5), nums, styles.badgeText]}>{count}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      {count > 0 ? (
        <View style={styles.active}>
          {pills.map((p) => (
            <Pill key={p.key} label={p.label} onPress={() => onChange(clearFilterPill(filters, p.key))} testID={`${testIDPrefix}-active-${p.key.replace(':', '-')}`} />
          ))}
          <View style={styles.results}>
            <Text style={[font(500, 13), foodText.muted, nums]} testID={`${testIDPrefix}-matches`}>
              {matchesLine(matches(filters))}
            </Text>
            <Pressable onPress={() => onChange(NO_RECIPE_FILTERS)} accessibilityRole="button" testID={`${testIDPrefix}-clear`} style={withPressed(styles.clearLink)}>
              <Text style={[font(800, 13), styles.copper]}>Clear filters</Text>
            </Pressable>
          </View>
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

/** One number range as a two-thumb slider (44 pt thumbs, snapping to the step); "Any" until moved. */
function RangeRow({ k, filters, onChange, onDragging, testIDPrefix }: { k: FilterMacro; filters: RecipeFilters; onChange: (f: RecipeFilters) => void; onDragging?: (dragging: boolean) => void; testIDPrefix: string }) {
  const b = FILTER_BOUNDS[k];
  const r = filters.ranges[k];
  const active = r.min !== null || r.max !== null;
  return (
    <View style={styles.range} testID={`${testIDPrefix}-range-${k}`}>
      <View style={styles.rangeHead}>
        <Text style={[font(700, 15), foodText.muted]}>{b.label}</Text>
        <Text style={[font(800, 15), nums, active && styles.copper]} testID={`${testIDPrefix}-range-${k}-summary`}>
          {rangeSummary(k, r)}
        </Text>
      </View>
      <RangeSlider label={b.label} scale={b} lo={r.min ?? b.min} hi={r.max ?? b.max} onChange={(lo, hi) => onChange(setFilterRange(filters, k, lo, hi))} testID={`${testIDPrefix}-range-${k}-slider`} onDragging={onDragging} />
    </View>
  );
}

/** A group title of the sheet: 16 pt, 800, sentence case, with a 4 x 16 accent bar; an optional small muted hint on the right. */
function GroupTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.titleLeft}>
        <View style={styles.titleBar} />
        <Text style={[font(800, 16), styles.titleText]} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {hint ? <Text style={[font(700, 11), styles.hint]}>{hint}</Text> : null}
    </View>
  );
}

/** A filter tile (v54): line icon in a 56 pt circle, label under it; picked = accent fill, 2.5 pt outline, tick badge (Dark: tint, accent outline, glow). */
function FilterTileButton({ tile, on, onPress, testID }: { tile: FilterTile; on: boolean; onPress: () => void; testID: string }) {
  const icon = FILTER_ICONS[tile.iconKey];
  const large = useLargeText();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={tile.label} testID={testID} style={({ pressed }) => [styles.tile, pressed && { opacity: pressedOpacity }]}>
      <View style={[styles.circle, on ? styles.circleOn : styles.circleOff]}>
        <Svg width={26} height={26} viewBox={icon.viewBox} color={on ? tileOnIcon : palette.text} accessibilityElementsHidden importantForAccessibility="no">
          {icon.node}
        </Svg>
        {on ? (
          <View style={styles.tick}>
            <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={palette.bg} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
              <Path d="M5 12.5l4.5 4.5L19 7.5" />
            </Svg>
          </View>
        ) : null}
      </View>
      <Text {...buttonLabelFit(tile.label, large)} style={[font(on ? 800 : 700, 11.5), styles.tileLabel, !large && styles.tileLabelLine, !on && { opacity: 0.8 }]}>
        {tile.label}
      </Text>
    </Pressable>
  );
}

/**
 * The Filter sheet (mockup v54): pinned header (title, 44 pt ×), scrolling body (Quick picks in a box, Meal unless fixed, Diet,
 * Protein source, Dish type, Per serving), pinned footer (Clear all, Show N recipes). Edits a draft; Show applies it, × drops it.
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
  const { text, space, sheetTitle, scheme } = useTheme();
  const [draft, setDraft] = useState(filters);
  // A held slider thumb keeps the sheet's list from scrolling (and from taking the next touch).
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    if (visible) setDraft(filters);
    else setHolding(false);
  }, [visible, filters]);
  const n = matches(draft);
  // Five tiles side by side, and two buttons on one line, have no room for their words at the largest text sizes.
  const large = useLargeText();
  const perRow = large ? 2 : FILTER_TILES_PER_ROW;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={[styles.column, styles.flex]}>
          {/* The header's line is drawn inside it: as a sibling it ran along the bottom of the sheet, under the buttons. */}
          <View style={[styles.header, { paddingHorizontal: space[4], paddingVertical: space[3] }]}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID={`${testIDPrefix}-sheet-title`}>
              {meal ? `Filter ${meal.toLowerCase()} recipes` : 'Filter recipes'}
            </Text>
            <CloseButton testID={`${testIDPrefix}-sheet-close`} onPress={onClose} />
            <Divider edge="bottom" />
          </View>
          <ScrollView style={styles.flex} scrollEnabled={!holding} contentContainerStyle={{ paddingHorizontal: space[4], paddingBottom: space[3] }}>
            {meal ? (
              <Text style={[font(500, 13), foodText.muted]} testID={`${testIDPrefix}-meal-fixed`}>
                Meal is set by the {meal} tab.
              </Text>
            ) : null}
            {filterSectionsFor(!!meal).map((section) => (
              <View key={section.key} style={[styles.section, section.boxed && [styles.quickBox, quickBoxStyle(scheme)]]} testID={section.boxed ? `${testIDPrefix}-sheet-${section.key}-box` : undefined}>
                <GroupTitle title={section.title} hint={section.hint} />
                {tileRows(section.tiles, perRow).map((row, i) => (
                  <View key={i} style={styles.tiles}>
                    {row.map((t) => (
                      <FilterTileButton key={t.id} tile={t} on={t.on(draft)} onPress={() => setDraft(t.toggle(draft))} testID={`${testIDPrefix}-sheet-${t.id}`} />
                    ))}
                    {Array.from({ length: perRow - row.length }, (_, j) => (
                      <View key={`pad${j}`} style={styles.tilePad} />
                    ))}
                  </View>
                ))}
              </View>
            ))}
            <View style={styles.section}>
              <GroupTitle title="Per serving" />
              {FILTER_MACROS.map((k) => (
                <RangeRow key={k} k={k} filters={draft} onChange={setDraft} onDragging={setHolding} testIDPrefix={testIDPrefix} />
              ))}
            </View>
          </ScrollView>
          <View style={[styles.footer, large && styles.footerStacked, { padding: space[4] }]}>
            <Divider edge="top" />
            <Pressable onPress={() => setDraft(NO_RECIPE_FILTERS)} accessibilityRole="button" testID={`${testIDPrefix}-sheet-clear`} style={({ pressed }) => [styles.clearAll, pressed && { opacity: pressedOpacity }]}>
              <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} style={[font(800, 15), styles.copper, styles.center]}>Clear all</Text>
            </Pressable>
            <Pressable
              onPress={() => onApply(draft)}
              accessibilityRole="button"
              testID={`${testIDPrefix}-sheet-show`}
              style={({ pressed }) => [styles.show, large && styles.showStacked, pressed && { opacity: pressedOpacity }]}
            >
              <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} style={[font(800, 16), nums, styles.showText, styles.center]}>{showLabel(n)}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  active: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  quickBox: { marginTop: 16, marginHorizontal: -6, paddingHorizontal: 6 - borderWidth.secondaryButton, paddingTop: 14, paddingBottom: 12, borderRadius: 20 },
  off: { opacity: 0.45 },
  filterButton: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: borderWidth.secondaryButton, borderColor: palette.controlEdge, backgroundColor: palette.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  section: { gap: 10, marginTop: 22 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleBar: { width: 4, height: 16, borderRadius: 2, backgroundColor: palette.primary },
  titleText: { color: palette.text },
  hint: { color: palette.text, opacity: 0.75 },
  tiles: { flexDirection: 'row' },
  tile: { flex: 1, alignItems: 'center', gap: 7, minHeight: tapTarget.min },
  tilePad: { flex: 1 },
  tileLabel: { textAlign: 'center', alignSelf: 'stretch' },
  tileLabelLine: { lineHeight: 13 },
  center: { textAlign: 'center' },
  circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  circleOff: { backgroundColor: palette.card, borderWidth: borderWidth.secondaryButton, borderColor: palette.controlEdge },
  circleOn: { backgroundColor: tileOnFill, borderWidth: 2.5, borderColor: tileOnEdge, shadowColor: palette.primary, shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  tick: { position: 'absolute', top: -3, right: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: tileOnEdge, alignItems: 'center', justifyContent: 'center' },
  pill: { minHeight: tapTarget.min, paddingHorizontal: 14, borderRadius: 999, borderWidth: borderWidth.secondaryButton, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pillOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  onText: { color: chipOnPageText },
  badge: { minWidth: 20, minHeight: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: palette.onPrimary },
  results: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginLeft: 'auto' },
  clearLink: { minHeight: tapTarget.min, justifyContent: 'center' },
  copper: { color: palette.copperText },
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  range: { gap: 8, paddingVertical: 6 },
  rangeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  clearAll: { minHeight: 48, paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center', borderWidth: borderWidth.secondaryButton, borderColor: palette.controlEdge, backgroundColor: palette.card },
  show: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  showText: { color: palette.onPrimary },
  footerStacked: { flexDirection: 'column-reverse', alignItems: 'stretch' },
  showStacked: { flex: 0, paddingVertical: 8, paddingHorizontal: 16 },
});
