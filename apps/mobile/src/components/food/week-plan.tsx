import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { AccentEdge } from '@/components/ui/accent-edge';
import {
  DAY_KIND_LABELS,
  DAY_STATUS_LABELS,
  HIGH_DAY_TEXT,
  WEEK_PATTERN_LABELS,
  formatPlainDayMonth,
  formatPlainWeekday,
  groupNumber,
  type DayKind,
  type DayTargetView,
  type WeekRow,
  type WeekView,
} from '@caltracker/shared';
import { longCardImage, painterCardStyle, weekStatusPillLayout } from '@/components/ui/painter-style';
import { dayKindChipColors } from '@/components/ui/painter-food';
import { useTheme } from '@/theme/use-theme';
import { weekPlanSubtitle } from '@/lib/week-plan-logic';
import { font } from './food-type';

// N3 (mockup nutrition-n3 v63, frames 1-2): the day-kind chip and the read-only "This week" card. Training / Rest are
// green chips, Higher an amber up arrow, Lower a blue down arrow (status tokens, not brand). The card is an accent card:
// palette accent only, 6 px left bar, a soft left gradient and an icon tile.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

function Arrow({ up, color, size = 14 }: { up: boolean; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.6} {...hidden}>
      <Path d={up ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'} />
    </Svg>
  );
}

function CheckCircle({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M8 12.5l2.8 2.8L16 9.5" />
    </Svg>
  );
}

function AlertCircle({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 7.5v5.5M12 16.2v.1" />
    </Svg>
  );
}

function CalendarIcon({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} strokeWidth={2.2} {...hidden}>
      <Rect x={3} y={5} width={18} height={16} rx={3} />
      <Path d="M8 3v4M16 3v4M3 10h18M9 15l2 2 4-4" />
    </Svg>
  );
}

/** The day-kind chip. Nothing for a Linear day (no plan): the card stays as it was. */
export function DayKindChip({ kind, testID }: { kind: DayKind | null; testID?: string }) {
  const { colors, scheme } = useTheme();
  const chip = dayKindChipColors(scheme);
  if (kind === null || kind === 'standard') return null;
  const label = DAY_KIND_LABELS[kind];
  if (kind === 'higher' || kind === 'lower') {
    const up = kind === 'higher';
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        testID={testID}
        style={[styles.chip, styles.arrowChip, { backgroundColor: up ? colors.warningBg : colors.infoBg, borderColor: up ? colors.warning : colors.info }]}
      >
        <Arrow up={up} color={up ? colors.warning : colors.info} />
      </View>
    );
  }
  const training = kind === 'training';
  return (
    <View accessible accessibilityLabel={label} testID={testID} style={[styles.chip, { backgroundColor: chip.fill, borderColor: chip.edge }]}>
      <View style={[styles.kindMark, { backgroundColor: chip.mark, borderRadius: training ? 2 : 4 }]} />
      <Text style={[font(800, 12), { color: chip.label }]} maxFontSizeMultiplier={1.4}>
        {training ? 'Training' : 'Rest'}
      </Text>
    </View>
  );
}

/** One line under the day card's chip: why the day's target is what it is. */
export function dayKindNote(kind: DayKind | null, highSource: DayTargetView['highSource'] = null): string | null {
  switch (kind) {
    case 'higher':
      return HIGH_DAY_TEXT[highSource ?? 'weekPlan'];
    case 'lower':
      return 'Lower day in your weekly plan.';
    case 'training':
      return 'Training day: a workout is scheduled today.';
    case 'rest':
      return 'Rest day in your weekly plan.';
    default:
      return null;
  }
}

function rowLabel(r: WeekRow, floor: number): string {
  const day = formatPlainWeekday(r.date);
  const kind = r.kind && r.kind !== 'standard' ? `, ${DAY_KIND_LABELS[r.kind]}` : '';
  const target = r.target !== null ? `, target ${groupNumber(r.target)} kcal` : '';
  const eaten = r.eaten !== null ? `, eaten ${groupNumber(r.eaten)} kcal` : '';
  const status =
    r.status === 'not_logged'
      ? `, ${DAY_STATUS_LABELS.not_logged}`
      : r.status === 'below_floor'
        ? `, ${DAY_STATUS_LABELS.below_floor} of ${groupNumber(floor)} kcal`
        : r.status === 'on_track'
          ? `, ${DAY_STATUS_LABELS.on_track}`
          : r.status === 'today'
            ? ', today'
            : '';
  return `${day}${kind}${target}${eaten}${status}`;
}

function Row({ r, floor }: { r: WeekRow; floor: number }) {
  const { colors, scheme } = useTheme();
  const today = r.status === 'today';
  let middle;
  if (r.status === 'not_logged') {
    middle = (
      <View style={[styles.pill, { borderColor: colors.line }]}>
        <AlertCircle color={colors.text2} />
        <Text style={[font(700, 12), { color: colors.text2 }]} maxFontSizeMultiplier={1.4}>
          {DAY_STATUS_LABELS.not_logged}
        </Text>
      </View>
    );
  } else if (r.status === 'below_floor') {
    middle = (
      <View style={[styles.pill, { borderColor: colors.line }]} testID="food-week-below-floor">
        <AlertCircle color={colors.text} />
        <Text style={[font(700, 12), { color: colors.text }]} maxFontSizeMultiplier={1.4}>
          Under {groupNumber(floor)}
        </Text>
      </View>
    );
  } else if (r.status === 'unknown') {
    middle = <View style={styles.flex} />;
  } else {
    const pct = r.eaten !== null && r.target ? Math.min(100, Math.round((r.eaten / r.target) * 100)) : 0;
    middle = (
      <View style={styles.barWrap}>
        {r.status === 'on_track' ? <CheckCircle color={colors.success} /> : null}
        <View style={[styles.track, { backgroundColor: colors.track }, r.status === 'upcoming' && [styles.dashed, { borderColor: colors.line }]]}>
          {pct > 0 ? <View style={[styles.fill, { width: `${pct}%`, backgroundColor: colors.primary }]} /> : null}
        </View>
      </View>
    );
  }
  const kk = r.target === null ? '' : r.eaten === null ? `${groupNumber(r.target)} target` : `${groupNumber(r.eaten)} / ${groupNumber(r.target)}`;
  return (
    <View
      accessible
      accessibilityLabel={rowLabel(r, floor)}
      testID={`food-week-row-${r.date}`}
      style={[styles.row, today && [styles.todayRow, painterCardStyle('nested', scheme, 20), { padding: 6, paddingLeft: 9, gap: 8, flexDirection: 'row' as const }]]}
    >
      {today ? <AccentEdge radius={10} width={3} tint={colors.accentText} /> : null}
      <Text style={[font(800, 14), styles.dow, { color: colors.text }]} maxFontSizeMultiplier={1.4} numberOfLines={1}>
        {r.dow}
      </Text>
      <View style={r.kind === 'training' || r.kind === 'rest' ? styles.chipCol : styles.chipColArrow}>
        <DayKindChip kind={r.kind} />
      </View>
      {middle}
      <Text style={[font(700, 13), styles.kk, { color: colors.text2 }]} maxFontSizeMultiplier={1.4}>
        {kk}
      </Text>
    </View>
  );
}

/** The read-only week: each day's own target, eaten, and status. Only the coach can change the plan. */
export function WeekPlanCard({ week }: { week: WeekView }) {
  const { colors, text, scheme } = useTheme();
  const sunday = week.rows[6].date;
  const range = `${formatPlainDayMonth(week.monday)} – ${formatPlainDayMonth(sunday)}`;
  const subtitle = weekPlanSubtitle(WEEK_PATTERN_LABELS[week.pattern], week.planFrom ? `${formatPlainWeekday(week.planFrom)} ${formatPlainDayMonth(week.planFrom)}` : null);
  return (
    <View
      testID="food-week-card"
      style={[
        styles.card,
        { ...painterCardStyle('l1', scheme), padding: 16, paddingLeft: 22, gap: 12, backgroundImage: longCardImage(scheme) },
      ]}
    >
      <AccentEdge radius={20} width={6} tint={colors.accentText} />
      <View style={styles.head}>
        <View style={[styles.iconTile, { backgroundColor: colors.card }]}>
          <CalendarIcon color={colors.accentText} />
        </View>
        <View style={styles.flex}>
          <Text style={[font(800, 17), { color: colors.text }]} accessibilityRole="header">
            {range}
          </Text>
          <Text style={[font(700, 13), { color: colors.text2 }]} testID="food-week-plan">
            {subtitle}
          </Text>
        </View>
      </View>
      <View>
        {week.rows.map((r) => (
          <Row key={r.date} r={r} floor={week.floor} />
        ))}
      </View>
      <View style={[styles.stats, { borderTopColor: colors.divider }]}>
        <Stat label="Week target" value={`${groupNumber(week.weekTarget)} kcal`} />
        <Stat label="Logged so far" value={`${groupNumber(week.loggedSoFar)} kcal`} />
        <Stat label="Days logged" value={`${week.daysLogged} of ${week.daysSoFar}`} />
      </View>
      <Text style={text('caption')} testID="food-week-floor">
        {week.floorHolds ? `Each day stays at ${groupNumber(week.floor)} kcal or more. ` : ''}Only your coach can change this plan.
      </Text>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[font(700, 12), { color: colors.text2 }]}>{label}</Text>
      <Text style={[font(800, 15), { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 20, padding: 16, paddingLeft: 22, gap: 12, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', flexShrink: 0, gap: 5, borderWidth: 1.5, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 2 },
  arrowChip: { paddingHorizontal: 9, paddingVertical: 3 },
  kindMark: { width: 8, height: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 6, paddingHorizontal: 6, borderRadius: 10 },
  todayRow: { overflow: 'hidden', paddingLeft: 9 },
  dow: { minWidth: 36 },
  // Fits the widest chip ("Training") up to the chips' 1.4x text cap.
  chipCol: { width: 104 },
  chipColArrow: { width: 44 },
  barWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  dashed: { borderWidth: 1, borderStyle: 'dashed', backgroundColor: 'transparent' },
  fill: { height: '100%', borderRadius: 4 },
  pill: { ...weekStatusPillLayout, flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderStyle: 'dashed', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  kk: { textAlign: 'right', flexShrink: 0, marginLeft: 'auto' },
  stats: { flexDirection: 'row', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  stat: { flex: 1, gap: 2 },
});

