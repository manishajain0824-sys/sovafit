import type { ReactNode } from 'react';
import type { ColorValue } from 'react-native';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { groupNumber, type DayKind, type DayTargetView, type KcalCard as KcalCardData } from '@caltracker/shared';
import type { GoalSource } from '@/lib/food-api';
import { fontFamilyFor } from '@/theme/fonts';
import { featureFill, macroColor, onFeature, onFeature2, palette, trackOnFeature } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { Hero } from '@/components/ui/hero';
import { kcalCardHeroStyle, kcalCardLight } from '@/components/ui/painter-food';
import { font } from './food-type';
import { ringSize } from './kcal-ring-size';
import { DayKindChip, dayKindNote } from './week-plan';

/** The big number stops growing here; the words next to it keep growing (and wrap). */
const BIG_MAX_SCALE = 1.4;

/** From this text scale the Target column drops under the ring (full width) so its words never split. */
const STACK_SCALE = 1.5;

const NAMES = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' } as const;

/**
 * The day's copper hero card (TH4): kcal left (or the day's total), each macro (with a bar when it has a target), and who
 * set the targets. Light-theme refresh: the tab's charcoal feature card (dark refresh: the elevated charcoal with a copper hairline), the total in the bold sans (onFeature, onFeature2
 * and trackOnFeature are today's ink, secondary and sand when the refresh is off).
 */
export function KcalCard({
  card,
  source = null,
  kind = null,
  highSource = null,
  eaten = 0,
  kcalTarget = null,
  dateLabel = null,
}: {
  card: KcalCardData;
  source?: GoalSource | null;
  /** N3: the day's kind in the coach's weekly plan (null = no plan: the card is exactly as before). */
  kind?: DayKind | null;
  /** E8: why a higher day is higher (the coach's pick or a scheduled workout), for the note under the chip. */
  highSource?: DayTargetView['highSource'];
  /** Kcal eaten and the day's kcal target (null = none set): the ring and the Target column. */
  eaten?: number;
  kcalTarget?: number | null;
  /** The day's header ("Fri 11 Dec"), shown with the day-kind chip as in the N3 mockup. */
  dateLabel?: string | null;
}) {
  const { restyled, lift, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Light = a white hero card (owner, 17 Dec); Dark keeps the charcoal card. `lt` is null in Dark.
  const lt = kcalCardLight(scheme);
  const on = lt ? { color: lt.on } : styles.on;
  const muted = lt ? { color: lt.on2 } : styles.muted;
  // The client's own goal never reads as the coach's: "Changed by you · coach set 1,850 kcal".
  const byYou = source?.byClient ? (source.coachCalories !== null ? `Changed by you · coach set ${groupNumber(source.coachCalories)} kcal` : 'Changed by you') : null;
  // The N3 card has no "set by" line; it only says so when the client changed the goal or no targets exist.
  const footer = card.hasTargets ? byYou : "Your coach hasn't set targets yet";
  const note = dayKindNote(kind, highSource);
  return (
    <Hero style={[styles.card, restyled && [styles.feature, lift('feature')], kcalCardHeroStyle(scheme)]} testID="food-kcal-card">
      {dateLabel ? (
        <View style={styles.kindRow}>
          <Text style={[font(800, 15), on, styles.flexShrink]} accessibilityRole="header">
            {dateLabel}
          </Text>
          <DayKindChip kind={kind} />
        </View>
      ) : null}
      <View style={styles.top}>
        <Ring size={ringSize(fontScale)} track={lt?.track} stroke={lt?.ring} fraction={kcalTarget ? Math.min(1, eaten / kcalTarget) : 0}>
          <Text style={[styles.big, restyled && styles.bigRefresh, on]} testID="food-kcal-headline" maxFontSizeMultiplier={BIG_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
            {card.headline}
          </Text>
          <Text style={[font(700, 12), muted, styles.center]} testID="food-kcal-caption" maxFontSizeMultiplier={1.2}>
            {card.caption}
          </Text>
        </Ring>
        <View style={[styles.target, fontScale >= STACK_SCALE && styles.targetStacked]} testID="food-kcal-target">
          <Text style={[font(800, 12), muted, styles.caps]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>Target</Text>
          <Text style={[styles.targetNum, restyled && styles.bigRefresh, styles.targetSize, on]} maxFontSizeMultiplier={BIG_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
            {kcalTarget === null ? '–' : groupNumber(kcalTarget)}
          </Text>
          <Text style={[font(700, 14), muted]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>kcal · eaten {groupNumber(eaten)}</Text>
        </View>
      </View>
      {card.bars.map((b) => {
        const pct = b.fraction === null ? null : Math.round(Math.min(1, b.fraction) * 100);
        const color = lt ? lt.macro[b.key] : macroColor[b.key];
        return (
          <View key={b.key} style={styles.bar}>
            <View style={styles.barHead}>
              <MacroIcon kind={b.key} color={color} />
              <Text style={[font(800, 14), { color }, styles.flexShrink]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{NAMES[b.key]}</Text>
              <Text style={[font(700, 13), muted, styles.flex, styles.right]} testID={`food-bar-${b.key}`} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                <Text style={[font(800, 13), on]}>{b.eaten}</Text>
                {b.target !== null ? ` / ${b.target}` : ''} g
              </Text>
            </View>
            {/* A bar only against a target: with none, the number alone (an empty bar reads as zero). */}
            {pct !== null ? (
              <View style={[styles.track, lt && { backgroundColor: lt.track }]} accessibilityRole="image" accessibilityLabel={`${NAMES[b.key]} ${pct} percent`} testID={`food-track-${b.key}`}>
                <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
              </View>
            ) : null}
          </View>
        );
      })}
      {note ? (
        <View style={styles.kindRow} testID="food-day-kind">
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={lt ? lt.on2 : onFeature2} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M4 6h16v14H4zM8 3v4M16 3v4M4 11h16" />
          </Svg>
          <Text style={[font(700, 13), muted, styles.flex]}>{note}</Text>
        </View>
      ) : null}
      {footer ? (
        <Text style={[font(700, 13), muted]} testID="food-targets-by">
          {footer}
        </Text>
      ) : null}
    </Hero>
  );
}

const STROKE = 12;

/** The kcal ring: a track, the eaten share in copper starting at the top, the kcal left in the middle. */
function Ring({ size, fraction, track = trackOnFeature, stroke = palette.primary, children }: { size: number; fraction: number; track?: ColorValue; stroke?: ColorValue; children: ReactNode }) {
  const r = (size - STROKE) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <View style={[styles.ring, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no">
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={STROKE} fill="none" />
        {fraction > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={stroke}
            strokeWidth={STROKE}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circ * fraction} ${circ}`}
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

/** Protein (flexed arm), carbs (grain), fat (drop). */
function MacroIcon({ kind, color }: { kind: 'protein' | 'carbs' | 'fat'; color: ColorValue }) {
  return (
    <Svg {...iconProps} stroke={color}>
      {kind === 'protein' ? <Path d="M5 17c0-4 2-6 5-6l1-4 3 1-1 3c3 0 5 2 5 5 0 2-2 3-4 3H9c-2 0-4-1-4-2z" /> : null}
      {kind === 'carbs' ? <Path d="M12 21V8M12 8c0-2 1-4 3-5 0 2-1 4-3 5zM12 8C12 6 11 4 9 3c0 2 1 4 3 5zM12 14c0-2 1-4 3-5 0 2-1 4-3 5zM12 14c0-2-1-4-3-5 0 2 1 4 3 5z" /> : null}
      {kind === 'fat' ? <Path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /> : null}
    </Svg>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  top: { flexDirection: 'row', alignItems: 'center', columnGap: 16, rowGap: 8, flexWrap: 'wrap' },
  ring: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: STROKE + 4 },
  center: { textAlign: 'center' },
  target: { flex: 1, minWidth: 120, gap: 2 },
  targetStacked: { flexBasis: '100%' },
  caps: { textTransform: 'uppercase', letterSpacing: 0.6 },
  targetNum: { fontFamily: fontFamilyFor('sans', 800), color: onFeature },
  targetSize: { fontSize: 40, lineHeight: 48 },
  right: { textAlign: 'right' },
  // The big number in the serif (UI rules §1.10).
  big: { fontFamily: fontFamilyFor('serif', 700), fontSize: 30, lineHeight: 36, color: onFeature },
  bigRefresh: { fontFamily: fontFamilyFor('sans', 800) },
  feature: { backgroundColor: featureFill },
  on: { color: onFeature },
  muted: { color: onFeature2 },
  bar: { gap: 4 },
  barHead: { flexDirection: 'row', alignItems: 'center', columnGap: 6 },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  kindRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  track: { height: 7, borderRadius: 4, backgroundColor: trackOnFeature, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
});
