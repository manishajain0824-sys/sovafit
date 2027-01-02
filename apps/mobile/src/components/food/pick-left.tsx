import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { leftList, type DayLeft, type DayLeftItem } from '@caltracker/shared';
import { accentLine, painterCardStyle } from '@/components/ui/painter-style';
import { palette, radius, trackFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';

// Pick your meals (drawing v4, approved 30 Dec 2026): what is left of the day's goal, and a word when it is nearly or
// fully used. It only informs: nothing is ever blocked.

const tone = (s: DayLeftItem['status']) => (s === 'over' ? { color: palette.danger } : s === 'close' ? { color: palette.warning } : null);
const amount = (n: number) => Math.abs(n).toLocaleString('en-US');

export function LeftTodayCard({ line, left }: { line: string; left: DayLeft }) {
  const { scheme } = useTheme();
  const accent = accentLine('l1', scheme, true);
  const [kcal, ...grams] = left.items;
  return (
    <View style={[painterCardStyle('l1', scheme), styles.card]} testID="pick-left">
      {accent ? (
        <View pointerEvents="none" style={accent.clip}>
          <View style={accent.line} />
        </View>
      ) : null}
      <Text style={[font(700, 13), foodText.muted]} testID="pick-left-line">
        {line}
      </Text>
      {kcal ? (
        <Text testID="pick-left-kcal">
          <Text style={[font(800, 30), tone(kcal.status)]}>{amount(kcal.left)}</Text>
          <Text style={[font(700, 14), foodText.muted]}>{` kcal ${kcal.left < 0 ? 'over' : 'left'}`}</Text>
        </Text>
      ) : null}
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(left.usedShare * 100)}%` }]} />
      </View>
      {grams.length > 0 ? (
        <View style={styles.cols}>
          {grams.map((g) => (
            <View key={g.key} style={styles.col} testID={`pick-left-${g.key}`}>
              <View style={styles.rule} />
              <Text style={[font(800, 15), tone(g.status)]}>{`${amount(g.left)} g`}</Text>
              <Text style={[font(700, 12), foodText.muted, tone(g.status)]}>{`${g.key} ${g.left < 0 ? 'over' : 'left'}`}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Alert({ kind, title, body }: { kind: 'close' | 'over'; title: string; body: string }) {
  const color = kind === 'over' ? palette.danger : palette.warning;
  return (
    <View style={[styles.alert, { backgroundColor: kind === 'over' ? palette.dangerBg : palette.warningBg }]} accessible accessibilityLiveRegion="polite" testID={`pick-alert-${kind}`}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M12 3.5L2.5 20h19zM12 10v4.5M12 17.5v.01" />
      </Svg>
      <View style={styles.flex}>
        <Text style={[font(800, 14), { color }]}>{title}</Text>
        <Text style={[font(700, 13), { color }]}>{body}</Text>
      </View>
    </View>
  );
}

/** Red for what is over, yellow for what is nearly used up; nothing while there is room. */
export function LimitAlerts({ left, when }: { left: DayLeft; /** "today" or "on Monday". */ when: string }) {
  return (
    <>
      {left.over.length > 0 ? Alert({ kind: 'over', title: 'Over your limit', body: `${leftList(left.over)} over ${when}. You can still keep it.` }) : null}
      {left.close.length > 0 ? Alert({ kind: 'close', title: 'Close to your limit', body: `${leftList(left.close)} left ${when}.` }) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6 },
  flex: { flex: 1 },
  track: { height: 10, borderRadius: 5, backgroundColor: trackFill, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5, backgroundColor: palette.primary },
  cols: { flexDirection: 'row', gap: 12, marginTop: 4 },
  col: { flex: 1, gap: 2 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line, marginBottom: 6 },
  alert: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.card },
});
