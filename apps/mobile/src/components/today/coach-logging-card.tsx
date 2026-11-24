// Today's card while the coach logs the client's workout for them (approved LG5 board, card 2): "Luca is logging for
// you", the workout, how far he is ("12 of 23 sets · now: B1 Leg Press") and Watch live, which opens the read-only
// pages following him. Fed from the server: the log's own row (workout_logs.logged_by, from Today's fetchLogsForDays)
// and its copy, read again on every change of the row (Realtime), on return to the app and when Realtime (re)connects,
// so the count moves while Today is open and is never left stale after a dropped connection. It goes (Today reads its
// logs again) when the coach finishes or discards it, and when the client holds it again (hand back, reclaim).
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import type { WorkoutLogDoc } from '@caltracker/shared';
import { coachCardEnded, coachCardModel, coachLoggingTitle } from '@/lib/coach-watch';
import { fetchLog, fetchLogHolder } from '@/lib/log-api';
import { supabase } from '@/lib/supabase';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

export function CoachLoggingCard({
  logId,
  me,
  name,
  coachFirst,
  onWatch,
  onEnded,
}: {
  logId: string;
  /** The signed-in client: once they hold the log again, the card goes. */
  me: string | null;
  /** The workout's name, until the coach's copy has been read. */
  name: string;
  coachFirst: string | null;
  onWatch: () => void;
  /** The coach finished, discarded or handed it back: Today reads its logs again. */
  onEnded: () => void;
}) {
  const { text, space, radius } = useTheme();
  const [log, setLog] = useState<WorkoutLogDoc | null>(null);
  const onEndedRef = useLatest(onEnded);
  const meRef = useLatest(me);

  useEffect(() => {
    let alive = true;
    let reading = false;
    let again = false;
    const read = async () => {
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      try {
        do {
          again = false;
          const [holder, l] = await Promise.all([fetchLogHolder(logId).catch(() => undefined), fetchLog(logId).catch(() => undefined)]);
          if (!alive) return;
          if (coachCardEnded(holder, meRef.current)) {
            onEndedRef.current();
            return;
          }
          if (!l || l.status !== 'in_progress') continue; // offline (or a moment behind): keep what is shown
          setLog((prev) => (prev && prev.id === l.id && prev.revision > l.revision ? prev : l));
        } while (again && alive);
      } finally {
        reading = false;
      }
    };
    void read();
    let live = false;
    const channel = supabase
      .channel(`today-coach-${logId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'workout_logs', filter: `id=eq.${logId}` }, () => void read())
      .subscribe((status) => {
        const was = live;
        live = status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED;
        // (Re)connected: catch up on any change missed while the connection was down.
        if (live && !was) void read();
      });
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      alive = false;
      sub.remove();
      void supabase.removeChannel(channel);
    };
    // onEndedRef and meRef are stable refs.
  }, [logId, onEndedRef, meRef]);

  const model = log ? coachCardModel(log) : null;
  const title = coachLoggingTitle(coachFirst);
  const fraction = model ? Math.min(1, model.done / model.total) : 0;
  return (
    // An inverted card (ink in Light, ivory in Dark; TD4), so it never reads as the client's own workout.
    <View testID="today-coach-logging" style={[styles.card, { padding: space[4.5] + 2, gap: space[2] }]}>
      <View style={[styles.row, { gap: space[2] }]}>
        <View style={styles.dot} />
        <Text style={[text('caption'), styles.onInk, styles.overline]} accessibilityRole="header">
          {title}
        </Text>
      </View>
      <Text style={[text('screenTitle'), styles.onInk, styles.title]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
        {log?.name ?? name}
      </Text>
      {model ? (
        <>
          <View
            style={styles.track}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Sets your coach has ticked"
            accessibilityValue={{ min: 0, max: model.total, now: model.done }}
          >
            <View style={[styles.fill, { width: `${Math.round(fraction * 100)}%` }]} />
          </View>
          <Text testID="today-coach-progress" style={[text('body'), styles.onInk, styles.bold]}>
            {model.line}
          </Text>
        </>
      ) : null}
      <Pressable
        testID="today-coach-watch"
        onPress={onWatch}
        accessibilityRole="button"
        accessibilityLabel="Watch live"
        accessibilityHint={`Shows the workout as ${coachFirst ?? 'your coach'} logs it. You can look, not change anything.`}
        style={({ pressed }) => [styles.watch, { borderRadius: radius.pill, marginTop: space[2], paddingHorizontal: space[6] }, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={[text('button'), styles.onPrimary]}>Watch live</Text>
      </Pressable>
    </View>
  );
}

/** A ref that always holds the latest value (for a callback read inside a long-lived effect). */
function useLatest<T>(value: T): { current: T } {
  const [ref] = useState(() => ({ current: value }));
  ref.current = value;
  return ref;
}

const styles = StyleSheet.create({

  row: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.brand },
  card: { backgroundColor: palette.selected, borderRadius: 24, overflow: 'hidden' },
  // On the inverted card: its text, the copper bar and the one copper button.
  onInk: { color: palette.onSelected },
  overline: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 1.2, opacity: 0.8 },
  onPrimary: { color: palette.onPrimary },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  // No fixed line height: it would clip the text at large Dynamic Type sizes.
  title: { fontSize: 32, letterSpacing: -0.3 },
  track: { height: 6, borderRadius: 3, backgroundColor: palette.line, overflow: 'hidden', maxWidth: '62%' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: palette.meter },
  watch: { alignSelf: 'flex-start', minHeight: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
});
