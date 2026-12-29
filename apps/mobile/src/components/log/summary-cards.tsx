import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, groupSpace } from '@caltracker/design-tokens';
import { Card } from '@/components/ui';
import { Pill, SectionLabel } from '@/components/ui/kit-parts';
import { bigTotalImage, ladderText } from '@/components/ui/painter-style';
import { fontFamilyFor } from '@/theme/fonts';
import { TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useLargeText, useStackedRows } from '../../lib/use-large-text';
import { compareBars, keepRepsTogether, keepSetTogether, keepTogether, ringWordsMaxScale, summaryRing, SUMMARY_MAX_SCALE } from '../../lib/large-text';
import type { BigTotalView, CompareCardView, ExerciseRowView, StatsView, SummaryHeroView } from '@caltracker/shared';

// The Workout Summary's painter cards (mockup workout-summary.html): ring hero, stats strip, Total load compare card and the
// Exercise progress list. The numbers and words come from lib/summary-view.ts (shared compareWithLastSession); this file only draws.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
/** Words on this screen stop growing here (large-text.ts has the rules); titles stop at TITLE_MAX_SCALE (1.8). */
const cap = { maxFontSizeMultiplier: SUMMARY_MAX_SCALE } as const;
const titleCap = { maxFontSizeMultiplier: TITLE_MAX_SCALE } as const;
/** `still` (the saved picture): words stay at their normal size and the layout is the normal one, whatever the phone. */
const fixed = { maxFontSizeMultiplier: 1 } as const;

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
  const large = useLargeText();
  return (
    <View style={{ gap: groupSpace.insideRows }}>
      {large ? (
        // Large text: back and clipboard on their own line; title, name and pill under them at full width.
        <View style={{ gap: 8 }}>
          <View style={styles.row}>
            {back}
            <ClipboardIcon color={c.primary} />
          </View>
          <Text accessibilityRole="header" style={ladder('pageTitle')} {...titleCap}>
            Workout summary
          </Text>
          <Text testID="summary-name" style={ladder('secondary')} {...cap}>
            {name}
          </Text>
          <View style={styles.start}>
            <Pill label={countText} maxScale={SUMMARY_MAX_SCALE} />
          </View>
        </View>
      ) : (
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
      )}
      {children}
    </View>
  );
}

/** The hero (one per screen): the ring "6/8 Exercises improved" and the headline with its plain sentence. */
export function SummaryHeroCard({ hero, ring = true, still }: { hero: SummaryHeroView; ring?: boolean; still?: boolean }) {
  const { c, ladder } = useKit();
  const largeText = useLargeText();
  const large = largeText && !still;
  const { size: RING, stroke: RING_STROKE } = summaryRing(large);
  const r = (RING - RING_STROKE) / 2;
  const circ = 2 * Math.PI * r;
  const ringCap = still ? fixed : { maxFontSizeMultiplier: ringWordsMaxScale(large) };
  const words = (
    <>
      <Text testID="summary-headline" accessibilityRole="header" style={ladder('heroValue')} {...(large ? titleCap : {})} {...(still ? fixed : {})}>
        {hero.headline}
      </Text>
      <Text style={[ladder('secondary'), { marginTop: large ? 10 : 6 }]} {...(large ? cap : {})} {...(still ? fixed : {})}>{hero.sentence}</Text>
    </>
  );
  // A first time has nothing to count, so no ring: a plain card, and the big total under it is the accent one.
  if (!ring) {
    return (
      <Card variant="l1" testID="summary-hero" style={styles.heroPlain}>
        {words}
      </Card>
    );
  }
  return (
    <Card variant="hero" testID="summary-hero" style={large ? styles.heroColumn : styles.heroRow}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={hero.ringText === '—' ? 'No comparison yet' : `${hero.ringText.replace('/', ' of ')} exercises improved`}
        style={[styles.ring, { width: RING, height: RING }, large && styles.selfCentre]}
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
          <Text style={ladder('cardValue')} {...ringCap}>{hero.ringText}</Text>
          <Text style={[ladder('meta'), styles.center]} {...ringCap}>{'Exercises\nimproved'}</Text>
        </View>
      </View>
      <View style={large ? [styles.hr, { backgroundColor: c.divider }] : [styles.vr, { backgroundColor: c.divider }]} />
      <View style={large ? styles.selfStretch : styles.flex}>{words}</View>
    </Card>
  );
}

/** A first time: the total is the screen's main card (accent border and wash), the number large above its words. */
export function BigTotalCard({ total, still }: { total: BigTotalView; still?: boolean }) {
  const { scheme, c } = useKit();
  const largeText = useLargeText();
  const large = largeText && !still;
  return (
    <Card variant="l1" testID="summary-total" style={[styles.total, { borderColor: c.primary, backgroundImage: bigTotalImage(scheme) }]}>
      <View accessible accessibilityLabel={`${total.valueText} ${total.caption}`} style={styles.totalWords}>
        <Text style={[styles.totalValue, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit {...(large ? titleCap : {})} {...(still ? fixed : {})}>
          {total.valueText}
        </Text>
        <Text style={[styles.totalCaption, { color: c.text2 }]} {...(large ? cap : {})} {...(still ? fixed : {})}>
          {total.caption}
        </Text>
      </View>
    </Card>
  );
}

/** Total volume and its change since last time, side by side in one card. */
export function StatsStrip({ stats, still }: { stats: StatsView; still?: boolean }) {
  const { c, ladder } = useKit();
  const accent = stats.changeTone === 'up' ? c.copperText : c.text;
  const largeText = useLargeText();
  const large = largeText && !still;
  const words = still ? fixed : cap;
  // Large text: the halves stack, centred, with a horizontal divider; number and unit stay together.
  const cell = large ? [styles.selfStretch, styles.statCell] : [styles.flex, styles.statCell];
  return (
    <Card variant="l1" testID="summary-stats" style={large ? styles.statsColumn : styles.stats}>
      <View style={cell}>
        <Text testID="summary-stat-value" style={ladder('cardValue')} {...words}>
          {large ? keepTogether(stats.value) : stats.value}
        </Text>
        <Text style={ladder('meta')} {...words}>{stats.label}</Text>
      </View>
      <View style={large ? [styles.hr, { backgroundColor: c.divider }] : [styles.vr, { backgroundColor: c.divider }]} />
      <View style={cell}>
        <Text testID="summary-stat-change" style={[ladder('cardValue'), { color: accent }]} {...words}>
          {stats.changeText}
        </Text>
        <Text style={ladder('meta')} {...words}>Since last time</Text>
      </View>
    </Card>
  );
}

function UpArrowIcon({ color, scale = 1 }: { color: string; scale?: number }) {
  return (
    <Svg
      width={52 * scale}
      height={14 * scale}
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
export function CompareCard({ card, still }: { card: CompareCardView; still?: boolean }) {
  const { c, ladder } = useKit();
  const largeText = useLargeText();
  const large = largeText && !still;
  const bars = compareBars(large);
  const [last, now] = card.bars;
  const a11y = [`${card.title} ${card.valueText}`, last.stub ? 'first time' : `last time ${last.valueText}`, card.percentText]
    .filter(Boolean)
    .join(', ');
  const col = (b: typeof last, strong: boolean) => (
    <View style={[styles.barCol, large && styles.barColFill]}>
      <Text
        style={[strong ? ladder('cardTitle') : ladder('secondary'), strong ? null : { fontFamily: fontFamilyFor('sans', 500) }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        {...(large ? titleCap : {})}
        {...(still ? fixed : {})}
      >
        {b.valueText}
      </Text>
      <View
        style={[
          { width: strong ? bars.now : bars.last, height: b.height * bars.scale, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
          b.stub
            ? { borderWidth: 1, borderStyle: 'dashed', borderColor: c.text2, borderBottomWidth: 0, backgroundColor: 'transparent' }
            : { backgroundColor: strong ? c.primary : c.track },
        ]}
      />
      <View style={[styles.baseline, { backgroundColor: c.divider }]} />
      <Text style={[ladder('meta'), strong ? { color: c.text } : null]} {...(large ? titleCap : {})} {...(still ? fixed : {})}>{b.label}</Text>
    </View>
  );
  return (
    <Card variant="l1" testID="summary-total" style={{ gap: 6 }}>
      <View accessible accessibilityLabel={a11y} style={large ? styles.cmpColumn : styles.cmp}>
        <View style={large ? undefined : [styles.flex, styles.cmpLeft]}>
          <Text style={[ladder('cardTitle'), large ? null : styles.cmpTitle]} {...(large ? cap : {})} {...(still ? fixed : {})}>{card.title}</Text>
          <Text style={[styles.big, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit {...(large ? titleCap : {})} {...(still ? fixed : {})}>
            {large ? keepTogether(card.valueText) : card.valueText}
          </Text>
        </View>
        <View style={large ? styles.barsLarge : styles.bars}>
          {card.percentText ? (
            <View style={styles.pct} {...hidden}>
              <Pill label={card.percentText} variant="action" {...(large ? { maxScale: SUMMARY_MAX_SCALE } : {})} {...(still ? { maxScale: 1 } : {})} />
              <UpArrowIcon color={c.primary} scale={bars.scale} />
            </View>
          ) : null}
          <View style={[styles.row, { alignItems: 'flex-end', gap: 14 }, large && styles.selfStretch]}>
            {col(last, false)}
            {col(now, true)}
          </View>
        </View>
      </View>
      {card.firstTimeNote ? <Text style={ladder('meta')} {...(large ? cap : {})} {...(still ? fixed : {})}>{card.firstTimeNote}</Text> : null}
    </Card>
  );
}

/**
 * Exercise progress: one nested row per exercise (name, last or best set, a bar, a status pill, "Heaviest yet").
 * `inPost`: inside an opened post's card, so the rows have the Comment button's grey and the label stands alone (no line beside it) at its full distance to them.
 */
export function ExerciseList({ rows, inPost, still }: { rows: ExerciseRowView[]; inPost?: boolean; still?: boolean }) {
  const { c, ladder } = useKit();
  // From font scale 1.1 every row uses the stacked layout (the whole list together, never row by row).
  const largeRows = useStackedRows();
  const stacked = largeRows && !still;
  const sc = stacked ? cap : {};
  const sf = still ? fixed : {};
  const pillScale = still ? { maxScale: 1 } : {};
  return (
    <View style={inPost && { gap: groupSpace.betweenCards }}>
      <SectionLabel rule={!inPost} {...(stacked ? { maxScale: SUMMARY_MAX_SCALE } : {})} {...pillScale}>Exercise progress</SectionLabel>
      <View style={{ gap: groupSpace.betweenCards }}>
        {rows.map((e) => {
          const a11y = [e.name, e.detail, e.pill, e.heaviestYet ? (e.yetText ?? 'Heaviest yet').toLowerCase() : null].filter(Boolean).join(', ');
          if (stacked) {
            const pillVariant = e.status === 'up' || e.status === 'first' ? 'action' : 'neutral';
            return (
              <Card key={e.exerciseId} variant="row" accent testID={`summary-best-${e.exerciseId}`} style={[styles.exRow, inPost && { backgroundColor: c.fill }]}>
                <View accessible accessibilityLabel={a11y} style={{ gap: 2 }}>
                  <Text style={ladder('cardTitleSmall')} {...sc}>{e.name}</Text>
                  {e.detail ? <Text style={ladder('meta')} {...sc}>{keepSetTogether(e.detail)}</Text> : null}
                  {e.heaviestYet ? <Text style={[ladder('meta'), { color: c.copperText }]} {...sc}>{e.yetText ?? 'Heaviest yet'}</Text> : null}
                  {e.pill ? (
                    <View style={styles.stackedBarLine}>
                      <View style={styles.stackedBar}>
                        <View style={[styles.track, { backgroundColor: c.track }]}>
                          <View style={{ width: `${Math.round(e.fill * 100)}%`, height: 6, borderRadius: 3, backgroundColor: c.primary }} />
                        </View>
                      </View>
                      <Pill label={e.pill} variant={pillVariant} maxScale={SUMMARY_MAX_SCALE} />
                    </View>
                  ) : null}
                </View>
              </Card>
            );
          }
          return (
            <Card key={e.exerciseId} variant="row" accent testID={`summary-best-${e.exerciseId}`} style={[styles.exRow, inPost && { backgroundColor: c.fill }]}>
              <View accessible accessibilityLabel={a11y} style={[styles.row, styles.flex, { gap: 10 }]}>
                <View style={styles.exName}>
                  <Text style={ladder('cardTitleSmall')} {...sf}>{e.name}</Text>
                  {e.detail ? <Text style={ladder('meta')} {...sf}>{keepRepsTogether(e.detail)}</Text> : null}
                  {e.heaviestYet ? <Text style={[ladder('meta'), { color: c.copperText }]} {...sf}>{e.yetText ?? 'Heaviest yet'}</Text> : null}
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
                {e.pill ? <Pill label={e.pill} variant={e.status === 'up' || e.status === 'first' ? 'action' : 'neutral'} {...pillScale} /> : null}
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
  start: { alignSelf: 'flex-start' },
  selfCentre: { alignSelf: 'center' },
  selfStretch: { alignSelf: 'stretch' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroColumn: { flexDirection: 'column', alignItems: 'stretch', gap: 14 },
  heroPlain: { gap: 0 },
  total: { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 16 },
  totalWords: { alignSelf: 'stretch', alignItems: 'center' },
  totalValue: { fontFamily: fontFamilyFor('serif', 700), fontSize: 54, lineHeight: 62, textAlign: 'center', alignSelf: 'stretch' },
  totalCaption: { fontFamily: fontFamilyFor('sans', 800), fontSize: 15, textAlign: 'center' },
  hr: { height: 1, alignSelf: 'stretch' },
  statsColumn: { flexDirection: 'column', alignItems: 'stretch', gap: 12, paddingVertical: 12 },
  cmpColumn: { flexDirection: 'column', gap: 14 },
  barsLarge: { alignItems: 'center', alignSelf: 'stretch' },
  barColFill: { width: undefined, flex: 1 },
  stackedBarLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 8 },
  stackedBar: { flexGrow: 1, flexBasis: 96, minWidth: 96 },
  ring: { alignItems: 'center', justifyContent: 'center' },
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
