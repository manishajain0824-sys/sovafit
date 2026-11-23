import { StyleSheet, Text, View } from 'react-native';
import type { KcalCard as KcalCardData } from '@caltracker/shared';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { Hero } from '@/components/ui/hero';
import { font } from './food-type';

/** The big number stops growing here; the words next to it keep growing (and wrap). */
const BIG_MAX_SCALE = 1.4;

const NAMES = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' } as const;

/** The day's copper hero card (TH4): kcal left (or the day's total), each macro (with a bar when it has a target), and who set the targets. */
export function KcalCard({ card, coachName }: { card: KcalCardData; coachName: string | null }) {
  const footer = card.hasTargets ? (coachName ? `Targets set by ${coachName}` : 'Targets set by your coach') : "Your coach hasn't set targets yet";
  return (
    <Hero style={styles.card} testID="food-kcal-card">
      <View accessible accessibilityLabel={`${card.headline} ${card.caption}`} style={styles.head}>
        <Text style={styles.big} testID="food-kcal-headline" maxFontSizeMultiplier={BIG_MAX_SCALE}>
          {card.headline}
        </Text>
        <Text style={font(700, 17)} testID="food-kcal-caption">
          {card.caption}
        </Text>
      </View>
      {card.bars.map((b) => {
        const pct = b.fraction === null ? null : Math.round(Math.min(1, b.fraction) * 100);
        return (
          <View key={b.key} style={styles.bar}>
            <View style={styles.barHead}>
              <Text style={[font(800, 14), styles.flex]}>{NAMES[b.key]}</Text>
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
  big: { fontFamily: fontFamilyFor('serif', 700), fontSize: 52, lineHeight: 60, color: palette.text },
  muted: { color: palette.text2 },
  bar: { gap: 4 },
  barHead: { flexDirection: 'row', alignItems: 'baseline' },
  flex: { flex: 1 },
  track: { height: 8, borderRadius: 4, backgroundColor: palette.fill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: palette.meter },
});
