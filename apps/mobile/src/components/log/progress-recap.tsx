import type { ProgressRecap, RecapBadge, RecapExercise, RecapOverall, RecapTotal } from '@caltracker/shared';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { fontFamilyFor } from '@/theme/fonts';
import { recapColors, type RecapColors } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// The workout summary's progress recap (head coach #46, 9 Dec 2026; target sovafit-ops/feedback/media/
// 2026-12-09-progress-target.png): the header, the Total Load card, Exercise Progress and Overall Progress. The numbers
// come from the shared progressRecap; this file only draws them.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
/** Below this width (iPhone SE) the cards stack instead of sitting side by side. */
const NARROW = 375;

function useRecap() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  return { ...theme, c: recapColors(theme.scheme), narrow: width < NARROW };
}

/** The soft copper glow in the page's top-right corner (Screen's backdrop: it scrolls with the page). */
export function RecapGlow() {
  const { c } = useRecap();
  const { width } = useWindowDimensions();
  const h = 420;
  return (
    <Svg width={width} height={h} {...hidden}>
      <Defs>
        <RadialGradient id="recapGlow" cx={width} cy={0} r={Math.max(width * 0.85, 300)} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={c.glow} stopOpacity={c.glowOpacity} />
          <Stop offset="0.45" stopColor={c.glow} stopOpacity={c.glowOpacity * 0.35} />
          <Stop offset="1" stopColor={c.glow} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x={0} y={0} width={width} height={h} fill="url(#recapGlow)" />
    </Svg>
  );
}

function DumbbellIcon({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" {...hidden}>
      <Path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
    </Svg>
  );
}

function TrendIcon({ color, tone, size = 40 }: { color: string; tone: RecapOverall['tone']; size?: number }) {
  const d = tone === 'up' ? 'M3 17l6-6 4 4 8-8M15 7h6v6' : tone === 'down' ? 'M3 7l6 6 4-4 8 8M15 17h6v-6' : 'M3 12h18M15 6l6 6-6 6';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d={d} />
    </Svg>
  );
}

/** The little curved arrow over "This Time" when the total went up. */
function UpArrow({ color }: { color: string }) {
  return (
    <Svg width={34} height={18} viewBox="0 0 34 18" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M2 16C6 8 14 4 28 4" />
      <Path d="M23 1l5 3-4 4" />
    </Svg>
  );
}

/** Header: dumbbell, "WORKOUT PROGRESS", the workout's name in bold italic and a short copper underline. */
export function RecapHeader({ name, children }: { name: string; children?: ReactNode }) {
  const { c, space, text } = useRecap();
  return (
    <View style={{ gap: space[2] }}>
      <View style={[styles.row, { gap: space[2] }]}>
        <DumbbellIcon color={c.copper} />
        <Text style={[text('caption'), styles.overline, { color: c.text }]}>WORKOUT PROGRESS</Text>
      </View>
      <Text style={[styles.name, { color: c.text }]} accessibilityRole="header" testID="summary-name">
        {name}
      </Text>
      <View style={[styles.underline, { backgroundColor: c.copper }]} />
      {children}
    </View>
  );
}

const cardStyle = (c: RecapColors, dark: boolean, radius: number): ViewStyle => ({
  backgroundColor: dark ? c.dark : c.card,
  borderColor: dark ? c.darkEdge : c.cardEdge,
  borderWidth: 1,
  borderRadius: radius,
  boxShadow: dark ? c.darkShadow : c.cardShadow,
});

/** The dark Total Load card: the big number, and last time against this time as two bars (an arrow when it went up). */
export function TotalLoadCard({ total }: { total: RecapTotal }) {
  const { c, space, radius, text, narrow } = useRecap();
  const label = total.metric === 'load' ? 'Total Load' : 'Total Reps';
  const a11y = [`${label} ${total.text}`, total.previousText ? `last time ${total.previousText}` : 'first time'].join(', ');
  const number = (
    <View style={narrow ? null : styles.flex}>
      <Text style={[text('sectionHeading'), styles.loadLabel, { color: c.copperOnDark }]}>{label}</Text>
      <Text style={[styles.big, { color: c.onDark }]} numberOfLines={1} adjustsFontSizeToFit>
        {total.value}
        <Text style={styles.bigUnit}>{` ${total.unit}`}</Text>
      </Text>
      {total.previous === null ? <Text style={[text('caption'), { color: c.onDark2 }]}>First time · next time you’ll see the change</Text> : null}
    </View>
  );
  return (
    <View testID="summary-total" accessible accessibilityLabel={a11y} style={[cardStyle(c, true, radius.card), { padding: space[4] }, narrow ? { gap: space[3] } : [styles.row, { gap: space[4] }]]}>
      {number}
      {total.previous !== null ? (
        <>
          {narrow ? <View style={[styles.hRule, { backgroundColor: c.dividerOnDark }]} /> : <View style={[styles.vRule, { backgroundColor: c.dividerOnDark }]} />}
          <LoadChart total={total} previous={total.previous} c={c} wide={narrow} />
        </>
      ) : null}
    </View>
  );
}

const CHART_H = 84;

function LoadChart({ total, previous, c, wide }: { total: RecapTotal; previous: number; c: RecapColors; wide: boolean }) {
  const { text, space } = useTheme();
  const max = Math.max(total.current, previous);
  const bar = (v: number) => Math.max(6, Math.round((v / max) * CHART_H));
  const col = (value: string, h: number, color: string, caption: string, arrow: boolean) => (
    <View style={[styles.chartCol, wide ? styles.flex : { width: 64 }]}>
      {arrow ? <UpArrow color={c.copper} /> : null}
      <Text style={[text('caption'), styles.bold, { color: c.onDark }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <View style={[styles.bar, { height: h, backgroundColor: color, marginTop: space[1] }]} />
      <View style={[styles.baseline, { backgroundColor: c.onDark2 }]} />
      <Text style={[text('caption'), { color: c.onDark2, marginTop: space[1] }]} numberOfLines={1}>
        {caption}
      </Text>
    </View>
  );
  return (
    <View style={[styles.row, styles.bottom, { gap: space[2] }, wide ? null : { width: 136 }]}>
      {col(total.previousText ?? '', bar(previous), c.prevBarOnDark, 'Last Time', false)}
      {col(total.text, bar(total.current), c.copper, 'This Time', total.up)}
    </View>
  );
}

function Badge({ badge, c }: { badge: RecapBadge; c: RecapColors }) {
  const { text } = useTheme();
  const [bg, fg] =
    badge.tone === 'up' ? [c.upBg, c.upText] : badge.tone === 'down' ? [c.downBg, c.downText] : badge.tone === 'first' ? [c.firstBg, c.firstText] : [c.sameBg, c.sameText];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[text('caption'), styles.bold, { color: fg }]} numberOfLines={1}>
        {badge.text}
      </Text>
    </View>
  );
}

/** This time (copper) over last time (beige); nothing at all without a last time to compare with. */
function Bars({ e, c }: { e: RecapExercise; c: RecapColors }) {
  if (e.previous === null) return <View style={styles.flex} />;
  const max = Math.max(e.current, e.previous ?? 0) || 1;
  const pct = (v: number) => `${Math.max(4, Math.round((v / max) * 100))}%` as const;
  return (
    <View style={[styles.flex, { gap: 5 }]}>
      <View style={[styles.hbar, { width: pct(e.current), backgroundColor: c.copper }]} />
      <View style={[styles.hbarPrev, { width: pct(e.previous), backgroundColor: c.prevBar }]} />
    </View>
  );
}

/**
 * Every exercise: this time and last time as two bars, and a short badge. With nothing to compare (a first time)
 * there is no "vs. Last Time" and no bars, only the best sets and their badges.
 */
export function ExerciseProgressCard({ exercises, heaviestYet, compared }: { exercises: RecapExercise[]; heaviestYet: ReadonlySet<string>; compared: boolean }) {
  const { c, space, radius, text, narrow } = useRecap();
  return (
    <View testID="summary-progress" style={[cardStyle(c, false, radius.card), { paddingHorizontal: space[4], paddingTop: space[4], paddingBottom: space[2] }]}>
      <View style={[styles.row, styles.between, { marginBottom: space[1] }]}>
        <Text style={[styles.cardTitle, { color: c.text }]} accessibilityRole="header">
          Exercise Progress
        </Text>
        {compared ? <Text style={[text('caption'), { color: c.text2 }]}>vs. Last Time</Text> : null}
      </View>
      {exercises.map((e, i) => {
        const pr = heaviestYet.has(e.exerciseId);
        const a11y = [e.name, e.best, e.lastBest ? `last time ${e.lastBest}` : null, e.badge?.text, pr ? 'heaviest yet' : null].filter(Boolean).join(', ');
        const name = (
          <View style={narrow || !compared ? styles.flex : styles.nameCol}>
            <Text style={[styles.exName, { color: c.text }]}>{e.name}</Text>
            <Text style={[text('caption'), { color: c.text2 }]}>{e.best}</Text>
            {e.lastBest && e.previous !== null && e.lastBest !== e.best ? (
              <Text style={[text('caption'), { color: c.text2 }]}>{`last ${e.lastBest}`}</Text>
            ) : null}
            {pr ? <Text style={[text('caption'), styles.bold, { color: c.firstText }]}>Heaviest yet</Text> : null}
          </View>
        );
        return (
          <View
            key={e.exerciseId}
            testID={`summary-best-${e.exerciseId}`}
            accessible
            accessibilityLabel={a11y}
            style={[{ paddingVertical: space[3], gap: space[2] }, i > 0 ? { borderTopWidth: 1, borderColor: c.divider } : null]}
          >
            {narrow ? (
              <>
                <View style={[styles.row, { gap: space[2] }]}>
                  {name}
                  {e.badge ? <Badge badge={e.badge} c={c} /> : null}
                </View>
                {e.previous !== null ? <Bars e={e} c={c} /> : null}
              </>
            ) : (
              <View style={[styles.row, { gap: space[3] }]}>
                {name}
                {compared ? <Bars e={e} c={c} /> : null}
                <View style={styles.badgeCol}>{e.badge ? <Badge badge={e.badge} c={c} /> : null}</View>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** The one percentage: the total against last time, on the dark card with a thin copper edge. */
export function OverallCard({ overall }: { overall: RecapOverall }) {
  const { c, space, radius, text } = useRecap();
  return (
    <View
      testID="summary-overall"
      accessible
      accessibilityLabel={`Overall progress ${overall.text} against last time`}
      style={[cardStyle(c, true, radius.card), styles.row, { paddingVertical: space[4], paddingHorizontal: space[4], gap: space[4] }]}
    >
      <View style={[styles.iconRing, { borderColor: c.darkEdge }]}>
        <TrendIcon color={c.copper} tone={overall.tone} size={30} />
      </View>
      <View style={[styles.vRule, { backgroundColor: c.dividerOnDark }]} />
      <View style={styles.flex}>
        <Text style={[text('caption'), styles.overline, { color: c.onDark }]}>OVERALL PROGRESS</Text>
        <Text style={[styles.percent, { color: c.copperOnDark }]} numberOfLines={1} adjustsFontSizeToFit>
          {overall.text}
        </Text>
        <Text style={[text('caption'), { color: c.onDark2 }]}>Total load vs last time</Text>
      </View>
    </View>
  );
}

/** The whole recap under the header: Total Load, Exercise Progress, Overall Progress (each only with something to show). */
export function RecapCards({ recap, heaviestYet }: { recap: ProgressRecap; heaviestYet: ReadonlySet<string> }) {
  const { space } = useTheme();
  if (!recap.total && recap.exercises.length === 0) return null;
  return (
    <View style={{ gap: space[4] }}>
      {recap.total ? <TotalLoadCard total={recap.total} /> : null}
      {recap.exercises.length > 0 ? <ExerciseProgressCard exercises={recap.exercises} heaviestYet={heaviestYet} compared={recap.compared} /> : null}
      {recap.overall ? <OverallCard overall={recap.overall} /> : null}
    </View>
  );
}

const sans = (w: 500 | 700 | 800) => fontFamilyFor('sans', w);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { justifyContent: 'space-between' },
  bottom: { alignItems: 'flex-end' },
  flex: { flex: 1 },
  bold: { fontFamily: sans(700) },
  overline: { fontFamily: sans(700), letterSpacing: 2.4, fontSize: 13 },
  // Bold italic: Bricolage ships no italic, so the 800 weight is slanted.
  name: { fontFamily: sans(800), fontSize: 34, lineHeight: 40, transform: [{ skewX: '-9deg' }], marginLeft: 2 },
  underline: { width: 64, height: 4, borderRadius: 2, marginTop: 2 },
  loadLabel: { fontSize: 18 },
  big: { fontFamily: sans(800), fontSize: 40, lineHeight: 46 },
  bigUnit: { fontFamily: sans(700), fontSize: 24 },
  vRule: { width: 1, alignSelf: 'stretch' },
  hRule: { height: 1, alignSelf: 'stretch' },
  chartCol: { alignItems: 'center' },
  bar: { width: '100%', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  baseline: { height: 1, alignSelf: 'stretch', opacity: 0.6 },
  cardTitle: { fontFamily: sans(800), fontSize: 20 },
  nameCol: { width: '40%' },
  exName: { fontFamily: sans(700), fontSize: 15, lineHeight: 19 },
  hbar: { height: 10, borderRadius: 5 },
  hbarPrev: { height: 7, borderRadius: 4 },
  badgeCol: { minWidth: 72, alignItems: 'flex-end' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  iconRing: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  percent: { fontFamily: sans(800), fontSize: 44, lineHeight: 50 },
});
