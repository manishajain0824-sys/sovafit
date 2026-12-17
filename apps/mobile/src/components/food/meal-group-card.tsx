import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { compactMacroLine, groupNumber, mealTitle, type MealGroup, type MealType } from '@caltracker/shared';
import type { ShownMeal } from '@/lib/food-logic';
import { useLargeText } from '@/lib/use-large-text';
import { photoUri } from '@/lib/outbox-files';

import { mealIconTile as TILE, mealKcalPill as PILL, palette, pressedOpacity, tileFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { AccentEdge } from '@/components/ui/accent-edge';
import { font, foodText } from './food-type';
import { MealThumb } from './meal-thumb';

// N3 mockup frame 1: one card per meal (Breakfast, Lunch, Dinner, Snack): a copper left edge, an icon tile, the foods
// logged in it, a kcal pill top right and a round + bottom right that opens Add food with this meal preselected.
// Type: meal title 15 / 700, food name 13 / 500 muted, serving 12 (the app bundles no 400 weight, so 500). Plain RN text sizes, so they follow the phone's text size.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', strokeWidth: 1.8 } as const;

function MealTypeIcon({ type, size = 26 }: { type: MealType; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={palette.primary} {...hidden}>
      {type === 'Breakfast' ? (
        <>
          <Circle cx={12} cy={12} r={4} />
          <Path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
        </>
      ) : null}
      {type === 'Lunch' ? (
        <>
          <Path d="M3 12h18a9 9 0 0 1-18 0z" />
          <Path d="M9 4c-.8 1 .8 2 0 3M14 4c-.8 1 .8 2 0 3" />
        </>
      ) : null}
      {type === 'Dinner' ? <Path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2.5 1.5-3.5 5-3.5 8h3.5" /> : null}
      {type === 'Snack' ? (
        <>
          <Path d="M20.5 12.5A8.5 8.5 0 1 1 11.5 3.5a3 3 0 0 0 4 4 3 3 0 0 0 5 5z" />
          <Path d="M9 10h.01M14 15h.01M9 15h.01" strokeWidth={2.6} />
        </>
      ) : null}
    </Svg>
  );
}

function PlusIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" {...line} strokeWidth={2.4} stroke={palette.primary} {...hidden}>
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** One meal type for the day: what was logged in it (each row opens that meal), its kcal and the + to add food to it. */
export function MealGroupCard({
  group,
  urls,
  onOpen,
  onAdd,
  planChip,
}: {
  group: MealGroup<ShownMeal>;
  urls: Record<string, string>;
  onOpen: (meal: ShownMeal) => void;
  onAdd: () => void;
  /** N4: how this meal compares with the plan ("As planned", "Swapped within plan", "Something else"). */
  planChip?: string | null;
}) {
  const { lift } = useTheme();
  const large = useLargeText();
  const { type, meals, calories } = group;
  const key = type.toLowerCase();
  return (
    <View style={[styles.card, lift()]} testID={`food-group-${key}`}>
      <AccentEdge radius={18} width={5} tint={palette.primary} />
      <View style={styles.tile}>
        <MealTypeIcon type={type} />
      </View>
      <View style={styles.divider} />
      <View style={styles.body}>
        <View style={[styles.head, large && styles.headStack]}>
          <Text style={[font(700, 15), large ? styles.titleFull : styles.flex]} accessibilityRole="header">
            {type}
          </Text>
          {planChip ? (
            <View style={styles.planChip} testID={`food-group-${key}-plan-chip`}>
              <Text style={[font(800, 12), foodText.muted]}>{planChip}</Text>
            </View>
          ) : null}
          <View style={[styles.pill, large && styles.pillBelow]} accessible accessibilityLabel={`${groupNumber(calories)} kilocalories`} testID={`food-group-${key}-kcal`}>
            <Text style={font(800, 16)} maxFontSizeMultiplier={1.3}>
              {groupNumber(calories)} <Text style={[font(700, 12), foodText.muted]}>kcal</Text>
            </Text>
          </View>
        </View>
        {meals.length === 0 ? (
          <Text style={[font(500, 13), foodText.muted]} testID={`food-group-${key}-empty`}>
            Nothing logged yet
          </Text>
        ) : (
          meals.map((m) => {
            const local = m.localPhoto;
            const thumb = local ? photoUri(local.thumbUri) : m.photo ? urls[m.photo.thumbPath] : undefined;
            const title = mealTitle(m);
            const macros = compactMacroLine(m.macros);
            const status = m.pending === 'failed' ? "Didn't save" : m.pending === 'sending' ? 'Saving…' : null;
            return (
              <Pressable
                key={m.id}
                onPress={() => onOpen(m)}
                accessibilityRole="button"
                accessibilityLabel={[title, macros, m.note, status].filter(Boolean).join(', ')}
                accessibilityHint="Edit this meal"
                testID={`meal-${m.id}`}
                style={({ pressed }) => [styles.row, pressed && { opacity: pressedOpacity }]}
              >
                {m.photo ? <MealThumb uri={thumb} size={32} radius={8} /> : null}
                <View style={styles.rowText}>
                  <Text style={[font(500, 13), foodText.muted]}>{title}</Text>
                  {macros ? <Text style={[font(500, 12), foodText.muted]}>{macros}</Text> : null}
                  {status ? (
                    <Text style={[font(700, 12), m.pending === 'failed' ? styles.failed : foodText.muted]} testID="meal-status">
                      {status}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })
        )}
        <Pressable
          onPress={onAdd}
          accessibilityRole="button"
          accessibilityLabel={`Add food to ${type}`}
          testID={`food-add-${key}`}
          ph-label="log_add_meal"
          hitSlop={8}
          style={({ pressed }) => [styles.plus, pressed && { opacity: pressedOpacity }]}
        >
          <PlusIcon />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    minHeight: 96,
    paddingVertical: 14,
    paddingLeft: 18,
    paddingRight: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    backgroundColor: tileFill,
    overflow: 'hidden',
  },
  tile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: TILE },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: palette.line },
  // Room on the right for the kcal pill (top) and the + (bottom).
  body: { flex: 1, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleFull: { alignSelf: 'stretch' },
  headStack: { flexDirection: 'column', alignItems: 'flex-start', alignSelf: 'stretch' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  rowText: { flex: 1, gap: 1 },
  failed: { color: palette.error },
  planChip: { paddingHorizontal: 10, minHeight: 24, borderRadius: 99, justifyContent: 'center', backgroundColor: palette.fill },
  pillBelow: { alignSelf: 'flex-start' },
  pill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, backgroundColor: PILL },
  plus: { alignSelf: 'flex-end', width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});
