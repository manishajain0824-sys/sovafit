import type { ReactNode } from 'react';
import type { ColorValue } from 'react-native';
import type { ThemeName } from '@caltracker/design-tokens';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { DAY_KIND_LABELS, groupNumber, kcalLeftLine, type DayKind, type KcalCard as KcalCardData } from '@caltracker/shared';
import type { GoalSource } from '@/lib/food-api';
import { fontFamilyFor } from '@/theme/fonts';
import { featureFill, macroColor, onFeature, onFeature2, palette, trackOnFeature } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { Hero } from '@/components/ui/hero';
import { kcalCardLight } from '@/components/ui/painter-food';
import { painterCardStyle } from '@/components/ui/painter-style';
import { Skeleton } from '@/components/ui/skeleton';
import { useLargeText } from '@/lib/use-large-text';
import { font } from './food-type';

/** The big number stops growing here; the words next to it keep growing (and wrap). */
const BIG_MAX_SCALE = 1.4;

const NAMES = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' } as const;

/**
 * Food tab screen 1 (nutrition mockup v17, compact): a small ring, "1,390 kcal left of 1,800", the day-kind chip
 * ("Training day"), three macro columns with thin bars, then the add row (children) inside the same card. Light is the
 * white hero card, Dark the charcoal one (owner, 17 Dec). Says who set the targets only when the client changed them
 * or none are set.
 */
export function KcalCard({
  card,
  source = null,
  kind = null,
  tag = null,
  eaten = 0,
  kcalTarget = null,
  loading = false,
  noTargetsLine = true,
  children,
}: {
  card: KcalCardData;
  source?: GoalSource | null;
  /** N3: the day's kind in the coach's weekly plan (null = no plan: no chip). */
  kind?: DayKind | null;
  /** A day of a temporary calorie week: "Holiday · until 6 Jan" (null = a normal day: nothing is drawn). */
  tag?: string | null;
  /** Kcal eaten and the day's kcal target (null = none set): the ring and the number. */
  eaten?: number;
  kcalTarget?: number | null;
  /** That day's food is still being read (nothing saved for it yet): grey shapes where the numbers go, never zeros (MJ 24 Dec, pic-2). */
  loading?: boolean;
  /** False until the targets were really read and there are none: the card never says "hasn't set targets yet" before it knows. */
  noTargetsLine?: boolean;
  /** The add row (Search, Scan, Manual, Recipes), drawn at the bottom of the card. */
  children?: ReactNode;
}) {
  const { restyled, lift, scheme } = useTheme();
  const large = useLargeText();
  const chip = kind !== null && kind !== 'standard' ? DAY_KIND_LABELS[kind] : null;
  // Light = a white hero card (owner, 17 Dec); Dark keeps the charcoal card. `lt` is null in Dark.
  const lt = kcalCardLight(scheme);
  const on = lt ? { color: lt.on } : styles.on;
  const muted = lt ? { color: lt.on2 } : styles.muted;
  const line = kcalLeftLine(eaten, kcalTarget);
  // Dark: the card is filled with the `loading` colour itself, so its shapes take the card's track colour to be seen.
  const shape = kcalShapeColor(scheme);
  // The client's own goal never reads as the coach's: "Changed by you · coach set 1,850 kcal".
  const byYou = source?.byClient ? (source.coachCalories !== null ? `Changed by you · coach set ${groupNumber(source.coachCalories)} kcal` : 'Changed by you') : null;
  const footer = card.hasTargets ? byYou : noTargetsLine ? "Your coach hasn't set targets yet" : null;
  // Light: a plain card like the week strip, no outline (mockup v19); Dark keeps the charcoal card.
  return (
    <Hero style={[styles.card, restyled && [styles.feature, lift('feature')], lt && [painterCardStyle('tile', 'light'), styles.card, styles.plain]]} testID="food-kcal-card">
      {tag ? (
        <View style={[styles.chip, styles.tag]} testID="food-stretch-tag">
          <Text style={[font(800, 12), on]}>{tag}</Text>
        </View>
      ) : null}
      <View style={styles.headRow}>
        <Ring size={RING_FIXED} stroke={RING_STROKE} track={lt?.track} color={lt?.ring} fraction={!loading && kcalTarget ? Math.min(1, eaten / kcalTarget) : 0} label={loading ? 'Loading' : `${line.headline} ${line.caption}`} />
        {loading ? (
          <View style={[styles.headText, styles.headLoading]} testID="food-kcal-loading">
            <Skeleton color={shape} width="78%" height={26} radius={8} />
            <Skeleton color={shape} width="34%" height={10} radius={5} />
          </View>
        ) : (
          <View style={styles.headText}>
            <Text style={[styles.big, on]} testID="food-kcal-headline" maxFontSizeMultiplier={BIG_MAX_SCALE}>
              {line.headline}
            </Text>
            <Text style={[font(500, 13), muted]} testID="food-kcal-caption" maxFontSizeMultiplier={1.6}>
              {line.caption}
            </Text>
          </View>
        )}
        {chip && !loading ? (
          <View style={styles.chip} testID="food-day-kind">
            <Text style={[font(800, 12), on]}>{chip}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.macros}>
        {card.bars.map((b) => {
          const pct = b.fraction === null ? null : Math.round(Math.min(1, b.fraction) * 100);
          const color = lt ? lt.macro[b.key] : macroColor[b.key];
          return (
            <View key={b.key} style={[styles.macro, large && styles.macroLarge]}>
              {loading ? (
                <>
                  <Skeleton color={shape} width="55%" height={12} radius={6} />
                  <Text style={[font(500, 12), muted]}>{NAMES[b.key]}</Text>
                  <Skeleton color={shape} width="100%" height={5} radius={3} />
                </>
              ) : (
                <>
              {/* One line at every text size: at the largest Dynamic Type the number shrinks to fit its column instead of wrapping mid-number. */}
              <Text style={[font(500, 12), muted]} testID={`food-bar-${b.key}`} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
                <Text style={[font(800, 13), on]}>{b.eaten}</Text>
                {b.target !== null ? ` / ${b.target}` : ''} g
              </Text>
              <Text style={[font(500, 12), muted]}>{NAMES[b.key]}</Text>
              {/* A bar only against a target: with none, the number alone (an empty bar reads as zero). */}
              {pct !== null ? (
                <View style={[styles.track, lt && { backgroundColor: lt.track }]} accessibilityRole="image" accessibilityLabel={`${NAMES[b.key]} ${pct} percent`} testID={`food-track-${b.key}`}>
                  <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
                </View>
              ) : null}
                </>
              )}
            </View>
          );
        })}
      </View>
      {footer ? (
        <Text style={[font(500, 13), muted]} testID="food-targets-by">
          {footer}
        </Text>
      ) : null}
      {children}
    </Hero>
  );
}

/** The colour of loading shapes on this card. Dark: the card is filled with the `loading` colour itself, so they take its track colour. */
export const kcalShapeColor = (scheme: ThemeName): ColorValue | undefined => (kcalCardLight(scheme) ? undefined : trackOnFeature);

const RING_STROKE = 6;

/** The kcal ring: a track, the eaten share in copper starting at the top, the kcal left in the middle. */
/** The ring is a progress mark only: a fixed size at every text size, the number sits beside it. */
const RING_FIXED = 52;
function Ring({ size, fraction, stroke, track = trackOnFeature, color = palette.primary, label }: { size: number; fraction: number; stroke: number; track?: ColorValue; color?: ColorValue; label: string }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <View style={[styles.ring, { width: size, height: size }]} accessible accessibilityRole="progressbar" accessibilityLabel={label}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no">
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {fraction > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circ * fraction} ${circ}`}
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        ) : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10, padding: 12 },
  plain: { borderRadius: 18 },
  // The day kind (mockup v19): a plain neutral chip, no icon, no outline.
  chip: { minHeight: 24, paddingHorizontal: 10, borderRadius: 99, justifyContent: 'center', backgroundColor: palette.fill },
  tag: { alignSelf: 'flex-end', maxWidth: '100%', paddingVertical: 4 },
  ring: { alignItems: 'center', justifyContent: 'center' },
  headRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6 },
  headLoading: { gap: 6 },
  headText: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0 },
  // The big number (UI rules §1.10).
  big: { fontFamily: fontFamilyFor('serif', 700), fontSize: 26, lineHeight: 30, color: onFeature },
  feature: { backgroundColor: featureFill },
  on: { color: onFeature },
  muted: { color: onFeature2 },
  macros: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  macro: { flexGrow: 1, flexBasis: 80, gap: 2 },
  // At the largest text a third of the card broke "Protein" inside the word: one macro per row.
  macroLarge: { flexBasis: '100%' },
  track: { height: 5, marginTop: 4, borderRadius: 3, backgroundColor: trackOnFeature, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
