import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, groupSpace } from '@caltracker/design-tokens';
import { Card } from '@/components/ui';
import { Pill, SectionLabel } from '@/components/ui/kit-parts';
import { ladderText } from '@/components/ui/painter-style';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import type { CompareCardView, ExerciseRowView, StatsView, SummaryHeroView } from '@caltracker/shared';

// The Workout Summary's painter cards (mockup workout-summary.html): ring hero, stats strip, Total load compare card and the
// Exercise progress list. The numbers and words come from lib/summary-view.ts (shared compareWithLastSession); this file only draws.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const RING = 92;
const RING_STROKE = 9;
const BAR_W = 44;
const BAR_W_LAST = 34;

function useKit() {
  const { scheme, text } = useTheme();
  return { scheme, c: colors[scheme], text, ladder: (r: Parameters<typeof ladderText>[0]) => ladderText(r, scheme) };
}

/** The clipboard in the header. */
export function ClipboardIcon({ color, size = 24 }: { color: string; size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...hidden}
    >
      <Rect x={5} y={4.5} width={14} height={16.5} rx={2.5} />
      <Path d="M9 4.5h6v-1a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1zM9 12.5l2 2 4-4.5" />
    </Svg>
  );
}

/** Header: back, clipboard, "Workout summary", the workout's name and the exercise count pill, then the detail lines (children). */
export function SummaryHeader({ back, name, countText, children }: { back: ReactNode; name: string; countText: string; children?: ReactNode }) {
  const { c, ladder } = useKit();
  return (
    <View style={{ gap: groupSpace.insideRows }}>
      <View style={styles.row}>
        {back}
        <ClipboardIcon color={c.primary} />
        <View style={styles.flex}>
          <Text accessibilityRole="header" style={ladder('pageTitle')}>
            Workout summary
          </Text>
          <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>
            <Text testID="summary-name" style={ladder('secondary')}>
              {name}
            </Text>
            <Pill label={countText} />
          </View>
        </View>
      </View>
      {children}
    </View>
  );
}

/** The hero (one per screen): the ring "6/8 Exercises improved" and the headline with its plain sentence. */
export function SummaryHeroCard({ hero }: { hero: SummaryHeroView }) {
  const { c, ladder } = useKit();
  const r = (RING - RING_STROKE) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <Card variant="hero" testID="summary-hero" style={styles.heroRow}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={hero.ringText === '—' ? 'No comparison yet' : `${hero.ringText.replace('/', ' of ')} exercises improved`}
        style={styles.ring}
      >
        <Svg width={RING} height={RING} {...hidden}>
          <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={c.track} strokeWidth={RING_STROKE} fill="none" />
          <Circle
            cx={RING / 2}
            cy={RING / 2}
            r={r}
            stroke={c.primary}
            strokeWidth={RING_STROKE}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circ * hero.ringFraction} ${circ}`}
            rotation={-90}
            origin={`${RING / 2}, ${RING / 2}`}
          />
        </Svg>
        <View style={styles.ringText} {...hidden}>
          <Text style={ladder('cardValue')}>{hero.ringText}</Text>
          <Text style={[ladder('meta'), styles.center]}>{'Exercises\nimproved'}</Text>
        </View>
      </View>
      <View style={[styles.vr, { backgroundColor: c.divider }]} />
      <View style={styles.flex}>
        <Text testID="summary-headline" accessibilityRole="header" style={ladder('heroValue')}>
          {hero.headline}
        </Text>
        <Text style={[ladder('secondary'), { marginTop: 6 }]}>{hero.sentence}</Text>
      </View>
    </Card>
  );
}

/** Total volume and its change since last time, side by side in one card. */
export function StatsStrip({ stats }: { stats: StatsView }) {
  const { c, ladder } = useKit();
  const accent = stats.changeTone === 'up' ? c.copperText : c.text;
  return (
    <Card variant="l1" testID="summary-stats" style={styles.stats}>
      <View style={[styles.flex, styles.statCell]}>
        <Text testID="summary-stat-value" style={ladder('cardValue')}>
          {stats.value}
        </Text>
        <Text style={ladder('meta')}>{stats.label}</Text>
      </View>
      <View style={[styles.vr, { backgroundColor: c.divider }]} />
      <View style={[styles.flex, styles.statCell]}>
        <Text testID="summary-stat-change" style={[ladder('cardValue'), { color: accent }]}>
          {stats.changeText}
        </Text>
        <Text style={ladder('meta')}>Since last time</Text>
      </View>
    </Card>
  );
}

function UpArrowIcon({ color }: { color: string }) {
  return (
    <Svg
      width={52}
      height={14}
      viewBox="0 0 52 14"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...hidden}
    >
      <Path d="M3 12Q24 2 44 8" />
      <Path d="M39 3l5 5-6 3" />
    </Svg>
  );
}

/**
 * Total load (or Total reps): the big value on the left, two bars on a shared baseline on the right. Last time is the muted
 * bar (a dashed stub with "—" the first time), This time the accent bar and the bold value; the change pill sits above the arrow.
 */
export function CompareCard({ card }: { card: CompareCardView }) {
  const { c, ladder } = useKit();
  const [last, now] = card.bars;
  const a11y = [`${card.title} ${card.valueText}`, last.stub ? 'first time' : `last time ${last.valueText}`, card.percentText]
    .filter(Boolean)
    .join(', ');
  const col = (b: typeof last, strong: boolean) => (
    <View style={styles.barCol}>
      <Text
        style={[strong ? ladder('cardTitle') : ladder('secondary'), strong ? null : { fontFamily: fontFamilyFor('sans', 500) }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {b.valueText}
      </Text>
      <View
        style={[
          { width: strong ? BAR_W : BAR_W_LAST, height: b.height, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
          b.stub
            ? { borderWidth: 1, borderStyle: 'dashed', borderColor: c.text2, borderBottomWidth: 0, backgroundColor: 'transparent' }
            : { backgroundColor: strong ? c.primary : c.track },
        ]}
      />
      <View style={[styles.baseline, { backgroundColor: c.divider }]} />
      <Text style={[ladder('meta'), strong ? { color: c.text } : null]}>{b.label}</Text>
    </View>
  );
  return (
    <Card variant="l1" testID="summary-total" style={{ gap: 6 }}>
      <View accessible accessibilityLabel={a11y} style={styles.cmp}>
        <View style={[styles.flex, styles.cmpLeft]}>
          <Text style={[ladder('cardTitle'), styles.cmpTitle]}>{card.title}</Text>
          <Text style={[styles.big, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {card.valueText}
          </Text>
        </View>
        <View style={styles.bars}>
          {card.percentText ? (
            <View style={styles.pct} {...hidden}>
              <Pill label={card.percentText} variant="action" />
              <UpArrowIcon color={c.primary} />
            </View>
          ) : null}
          <View style={[styles.row, { alignItems: 'flex-end', gap: 14 }]}>
            {col(last, false)}
            {col(now, true)}
          </View>
        </View>
      </View>
      {card.firstTimeNote ? <Text style={ladder('meta')}>{card.firstTimeNote}</Text> : null}
    </Card>
  );
}

/**
 * Exercise progress: one nested row per exercise (name, last or best set, a bar, a status pill, "Heaviest yet").
 * `inPost`: inside an opened post's card, so the rows have the Comment button's grey and the label stands alone (no line beside it) at its full distance to them.
 */
export function ExerciseList({ rows, inPost }: { rows: ExerciseRowView[]; inPost?: boolean }) {
  const { c, ladder } = useKit();
  return (
    <View style={inPost && { gap: groupSpace.betweenCards }}>
      <SectionLabel rule={!inPost}>Exercise progress</SectionLabel>
      <View style={{ gap: groupSpace.betweenCards }}>
        {rows.map((e) => {
          const a11y = [e.name, e.detail, e.pill, e.heaviestYet ? (e.yetText ?? 'Heaviest yet').toLowerCase() : null].filter(Boolean).join(', ');
          return (
            <Card key={e.exerciseId} variant="row" accent testID={`summary-best-${e.exerciseId}`} style={[styles.exRow, inPost && { backgroundColor: c.fill }]}>
              <View accessible accessibilityLabel={a11y} style={[styles.row, styles.flex, { gap: 10 }]}>
                <View style={styles.exName}>
                  <Text style={ladder('cardTitleSmall')}>{e.name}</Text>
                  {e.detail ? <Text style={ladder('meta')}>{e.detail}</Text> : null}
                  {e.heaviestYet ? <Text style={[ladder('meta'), { color: c.copperText }]}>{e.yetText ?? 'Heaviest yet'}</Text> : null}
                </View>
                {e.pill ? (
                  <View style={styles.bar}>
                    <View style={[styles.track, { backgroundColor: c.track }]}>
                      <View style={{ width: `${Math.round(e.fill * 100)}%`, height: 6, borderRadius: 3, backgroundColor: c.primary }} />
                    </View>
                  </View>
                ) : (
                  <View style={styles.flex} />
                )}
                {e.pill ? <Pill label={e.pill} variant={e.status === 'up' || e.status === 'first' ? 'action' : 'neutral'} /> : null}
              </View>
            </Card>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  ringText: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  vr: { width: 1, alignSelf: 'stretch' },
  stats: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  statCell: { alignItems: 'center', gap: 2 },
  cmp: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  cmpLeft: { justifyContent: 'center', minHeight: 150 },
  cmpTitle: { position: 'absolute', top: 0, left: 0 },
  big: { fontFamily: fontFamilyFor('sans', 800), fontSize: 30, lineHeight: 34 },
  bars: { alignItems: 'center', justifyContent: 'flex-end' },
  pct: { alignItems: 'center', marginBottom: 6, gap: 2 },
  barCol: { width: 66, alignItems: 'center', gap: 4 },
  baseline: { height: 1, alignSelf: 'stretch' },
  exRow: { paddingVertical: 10, paddingHorizontal: 12 },
  exName: { flex: 1.4, gap: 2 },
  bar: { flex: 1 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
});
