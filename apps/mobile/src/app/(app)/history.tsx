import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { localToday } from '@caltracker/shared';
import { Button, Card, ErrorText, OfflineTitle, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { fetchHistory, readCachedHistory } from '@/lib/history-api';
import { keepTogether, numberFit, stackedFill, stackWhenLarge, titleFit } from '@/lib/large-text';
import { useSession } from '@/lib/session';
import { useCachedLoad } from '@/lib/use-cached-load';
import { historyBack } from '@/lib/week-stat-boxes';
import { useLargeText } from '@/lib/use-large-text';
import { useUnits } from '@/lib/use-units';
import { historyRow, monthSummary, type CurrentCoach, type HistoryRow } from '@/lib/workout-history';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';

const LOAD_FAILED = 'Couldn’t load your history. Check your connection and pull down to try again.';

/** The client's finished workouts, newest first, under this month's summary. Opens from the saved copy offline. */
export default function History() {
  const router = useRouter();
  const { text, space, radius, lift } = useTheme();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const units = useUnits() ?? 'lb';
  // The phone can't read the coach's user id yet (get_my_coach returns only the name), so a coach-logged workout
  // reads "Logged by your coach" rather than naming someone who may not have logged it.
  const coach: CurrentCoach | null = null;
  const [refreshKey, setRefreshKey] = useState(0);
  // Opened from the You page's workouts box: Back names You (week-stat-boxes.ts).
  const { from } = useLocalSearchParams<{ from?: string }>();
  const backTo = historyBack(from);
  // Largest text on a small phone: the title broke inside the word and the month numbers ran into each other.
  const large = useLargeText();
  const history = useCachedLoad(
    userId && workspaceId ? `${userId}.${workspaceId}` : null,
    () => (userId && workspaceId ? readCachedHistory(userId, workspaceId) : Promise.resolve(null)),
    () => (userId && workspaceId ? fetchHistory(userId, workspaceId) : Promise.reject(new Error('signed out'))),
    refreshKey,
  );
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const data = history.data;
  const summary = data ? monthSummary(data.logs, data.prs, localToday(), timeZone) : null;
  const rows = data ? data.logs.map((l) => historyRow(l, units, coach, timeZone)) : [];

  return (
    <Screen refreshing={history.refreshing} onRefresh={() => setRefreshKey((k) => k + 1)}>
      <View style={[styles.row, { gap: space[2] }]}>
        <BackButton testID="back" accessibilityLabel={backTo.label} fallback={backTo.fallback} />
        <View style={styles.flex}>
          <OfflineTitle offline={history.status === 'offline' && !!data}>
            <Text style={[text('screenTitle'), styles.title]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE} {...titleFit('History', large)}>
              History
            </Text>
          </OfflineTitle>
        </View>
      </View>

      {history.status === 'loading' && !data ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
      {history.status === 'offline' && !data ? (
        <Card>
          <ErrorText code="history_load_failed">{LOAD_FAILED}</ErrorText>
          <Button variant="secondary" title="Try again" onPress={() => setRefreshKey((k) => k + 1)} />
        </Card>
      ) : null}

      {summary && data ? (
        <View testID="history-month" style={[styles.month, { borderRadius: radius.card, padding: space[4], gap: space[2.5] }, lift()]}>
          <Text style={[text('caption'), styles.overline]}>{summary.title}</Text>
          <View style={[styles.row, { gap: space[2] }, stackWhenLarge(large)]}>
            <Stat large={large} value={String(summary.workouts)} label={summary.workouts === 1 ? 'workout' : 'workouts'} />
            <Stat large={large} value={summary.time} label="training" />
            <Stat large={large} value={String(summary.prs)} label={summary.prs === 1 ? 'new PR' : 'new PRs'} />
          </View>
          {data.streak > 0 ? (
            <Text style={[text('sectionHeading'), styles.ink]}>{`🔥 ${data.streak}-week streak`}</Text>
          ) : null}
        </View>
      ) : null}

      {data && rows.length === 0 ? (
        <Text style={[text('body'), styles.muted]}>No finished workouts yet. They show here once you finish one.</Text>
      ) : null}

      {rows.length > 0 ? (
        <View style={{ gap: space[2] }}>
          {rows.map((r) => (
            <LogRow key={r.id} row={r} large={large} onPress={() => router.push({ pathname: '/log/[id]/summary', params: { id: r.id } })} />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

/** One month number with its word under it; at large text the three go one under the other, the word beside its number. */
function Stat({ value, label, large }: { value: string; label: string; large: boolean }) {
  const { text } = useTheme();
  return (
    <View style={[styles.flex, stackedFill(large), large && styles.statStack]} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={[text('bigNumber'), styles.ink, large && styles.statNumber]} {...numberFit(large)}>{value}</Text>
      <Text style={[text('caption'), styles.ink, styles.bold, large && styles.statWord]}>{label}</Text>
    </View>
  );
}

/** One finished workout. At large text the date is one line above the name: its narrow column broke it one letter a line. */
function LogRow({ row, large, onPress }: { row: HistoryRow; large: boolean; onPress: () => void }) {
  const { text, space, radius } = useTheme();
  return (
    <Pressable
      testID={`history-row-${row.id}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={row.label}
      accessibilityHint="Opens the workout summary"
      style={({ pressed }) => [
        styles.row,
        styles.logRow,
        { borderRadius: radius.button, paddingHorizontal: space[3.5], paddingVertical: space[3], gap: space[3] },
        pressed && styles.pressed,
      ]}
    >
      {large ? null : (
        <View style={styles.dateCol}>
          <Text style={[text('caption'), styles.bold]}>{row.dow}</Text>
          <Text style={[text('sectionHeading'), styles.dayNum]}>{row.num}</Text>
        </View>
      )}
      <View style={[styles.flex, { gap: 2 }]}>
        {large ? <Text style={[text('caption'), styles.bold]}>{keepTogether(`${row.dow} ${row.num}`)}</Text> : null}
        <Text style={text('sectionHeading')}>{row.name}</Text>
        <Text style={text('caption')}>{row.meta}</Text>
      </View>
      {row.pr ? (
        <View style={[styles.pr, { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 3 }]}>
          <Text style={[text('caption'), styles.ink, styles.heavy]}>PR</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  // Largest text: number and word on one line, the word dropping below when the two do not fit.
  statStack: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  statNumber: { flexShrink: 1, maxWidth: '100%' },
  statWord: { flexShrink: 1 },
  pressed: { opacity: pressedOpacity },
  back: {
    width: tapTarget.min,
    height: tapTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
  },
  title: { fontSize: 28 },
  ink: { color: palette.ink },
  muted: { color: palette.text2 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  heavy: { fontFamily: fontFamilyFor('sans', 800) },
  overline: { color: palette.ink, fontFamily: fontFamilyFor('sans', 700), textTransform: 'uppercase', letterSpacing: 0.6 },
  month: { backgroundColor: palette.card },
  logRow: { minHeight: 60, borderWidth: borderWidth.card, borderColor: palette.border },
  dateCol: { width: tapTarget.min, alignItems: 'center' },
  dayNum: { fontSize: 18, fontFamily: fontFamilyFor('sans', 800) },
  pr: { backgroundColor: palette.tape, borderWidth: borderWidth.secondaryButton, borderColor: palette.line },
});
