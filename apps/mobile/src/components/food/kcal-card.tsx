import { StyleSheet, Text, View } from 'react-native';
import { groupNumber, type DayKind, type KcalCard as KcalCardData } from '@caltracker/shared';
import type { GoalSource } from '@/lib/food-api';
import { fontFamilyFor } from '@/theme/fonts';
import { featureFill, onFeature, onFeature2, palette, trackOnFeature } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { Hero } from '@/components/ui/hero';
import { font } from './food-type';
import { DayKindChip, dayKindNote } from './week-plan';

/** The big number stops growing here; the words next to it keep growing (and wrap). */
const BIG_MAX_SCALE = 1.4;

const NAMES = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' } as const;

/**
 * The day's copper hero card (TH4): kcal left (or the day's total), each macro (with a bar when it has a target), and who
 * set the targets. Light-theme refresh: the tab's charcoal feature card (dark refresh: the elevated charcoal with a copper hairline), the total in the bold sans (onFeature, onFeature2
 * and trackOnFeature are today's ink, secondary and sand when the refresh is off).
 */
export function KcalCard({
  card,
  coachName,
  source = null,
  kind = null,
}: {
  card: KcalCardData;
  coachName: string | null;
  source?: GoalSource | null;
  /** N3: the day's kind in the coach's weekly plan (null = no plan: the card is exactly as before). */
  kind?: DayKind | null;
}) {
  const { restyled, lift } = useTheme();
  // The client's own goal never reads as the coach's: "Changed by you · coach set 1,850 kcal".
  const byYou = source?.byClient ? (source.coachCalories !== null ? `Changed by you · coach set ${groupNumber(source.coachCalories)} kcal` : 'Changed by you') : null;
  const footer = card.hasTargets ? (byYou ?? (coachName ? `Targets set by ${coachName}` : 'Targets set by your coach')) : "Your coach hasn't set targets yet";
  return (
    <Hero style={[styles.card, restyled && [styles.feature, lift('feature')]]} testID="food-kcal-card">
      <View accessible accessibilityLabel={`${card.headline} ${card.caption}`} style={styles.head}>
        <Text style={[styles.big, restyled && styles.bigRefresh]} testID="food-kcal-headline" maxFontSizeMultiplier={BIG_MAX_SCALE}>
          {card.headline}
        </Text>
        <Text style={[font(700, 17), styles.on]} testID="food-kcal-caption">
          {card.caption}
        </Text>
      </View>
      {kind && kind !== 'standard' ? (
        <View style={styles.kindRow} testID="food-day-kind">
          <DayKindChip kind={kind} />
          <Text style={[font(700, 13), styles.muted, styles.flex]}>{dayKindNote(kind)}</Text>
        </View>
      ) : null}
      {card.bars.map((b) => {
        const pct = b.fraction === null ? null : Math.round(Math.min(1, b.fraction) * 100);
        return (
          <View key={b.key} style={styles.bar}>
            <View style={styles.barHead}>
              <Text style={[font(800, 14), styles.on, styles.flex]}>{NAMES[b.key]}</Text>
              <Text style={[font(700, 14), styles.muted]} testID={`food-bar-${b.key}`}>
                {b.text}
              </Text>
            </View>
            {/* A bar only against a target: with none, the number alone (an empty bar reads as zero). */}
            {pct !== null ? (
              <View style={styles.track} accessibilityRole="image" accessibilityLabel={`${NAMES[b.key]} ${pct} percent`} testID={`food-track-${b.key}`}>
                <View style={[styles.fill, { width: `${pct}%` }]} />
              </View>
            ) : null}
          </View>
        );
      })}
      <Text style={[font(700, 13), styles.muted]} testID="food-targets-by">
        {footer}
      </Text>
    </Hero>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  // Wraps ("kcal left today" under the number) instead of cutting either off at large text sizes.
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  // The big number in the serif (UI rules §1.10).
  big: { fontFamily: fontFamilyFor('serif', 700), fontSize: 52, lineHeight: 60, color: onFeature },
  bigRefresh: { fontFamily: fontFamilyFor('sans', 800), fontSize: 40, lineHeight: 48 },
  feature: { backgroundColor: featureFill },
  on: { color: onFeature },
  muted: { color: onFeature2 },
  bar: { gap: 4 },
  barHead: { flexDirection: 'row', alignItems: 'baseline' },
  flex: { flex: 1 },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { height: 8, borderRadius: 4, backgroundColor: trackOnFeature, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: palette.meter },
});
