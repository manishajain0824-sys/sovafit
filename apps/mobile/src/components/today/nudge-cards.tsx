import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { CloseIcon } from '@/components/ui/icons';
import { nudgeAction, nudgeDismissKey, rememberDismissed, visibleNudges, type NudgeRow } from '@/lib/nudges-logic';
import { supabase } from '@/lib/supabase';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, smallPrimary } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The server's recent nudges for me (public.my_automation_nudges); nothing on any failure (offline, older server). */
async function fetchNudges(): Promise<NudgeRow[]> {
  const { data, error } = await supabase.rpc('my_automation_nudges');
  if (error || !data) return [];
  return data.map((r) => ({ id: r.id, key: r.key, title: r.title, body: r.body, workoutId: r.workout_id ?? null, createdAt: r.created_at }));
}

async function readDismissed(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(nudgeDismissKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Gentle cards from the coach's automations (A1: missed session, quiet week, scan reminder): neutral, an invitation,
 * never a count or a judgement. Each can be put away with x. The check-in itself is the form tile above, not here.
 * Text wraps freely (no fixed heights), so it holds at 1.3x text size.
 */
export function NudgeCards({ userId }: { userId: string }) {
  const [rows, setRows] = useState<NudgeRow[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void Promise.all([fetchNudges().catch(() => [] as NudgeRow[]), readDismissed(userId)]).then(([r, d]) => {
        if (!alive) return;
        setRows(r);
        setDismissed(d);
      });
      return () => {
        alive = false;
      };
    }, [userId]),
  );

  const shown = visibleNudges(rows, new Set(dismissed));
  if (shown.length === 0) return null;
  const put = (id: string) => {
    const next = rememberDismissed(new Set(dismissed), id, rows.map((r) => r.id));
    setDismissed(next);
    AsyncStorage.setItem(nudgeDismissKey(userId), JSON.stringify(next)).catch(() => undefined);
  };
  return (
    <View testID="nudge-cards" style={{ gap: 8 }}>
      {shown.map((n) => (
        <NudgeCard key={n.id} nudge={n} onDismiss={() => put(n.id)} />
      ))}
    </View>
  );
}

function NudgeCard({ nudge, onDismiss }: { nudge: NudgeRow; onDismiss: () => void }) {
  const { text, space, lift } = useTheme();
  const router = useRouter();
  const action = nudgeAction(nudge);
  return (
    <View testID={`nudge-${nudge.key}`} style={[styles.card, lift(), { padding: space[4], gap: space[2] }]}>
      <View style={styles.head}>
        <Text style={[text('sectionHeading'), styles.title]} accessibilityRole="header">
          {nudge.title}
        </Text>
        <Pressable
          testID={`nudge-dismiss-${nudge.key}`}
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel={`Hide: ${nudge.title}`}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <CloseIcon color={palette.text2} />
        </Pressable>
      </View>
      <Text style={[text('body'), styles.body]}>{nudge.body}</Text>
      {action ? (
        <Pressable
          testID={`nudge-action-${nudge.key}`}
          onPress={() => router.push(action.href)}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={({ pressed }) => [styles.action, { paddingHorizontal: space[4.5] }, pressed && styles.pressed]}
        >
          <Text style={[text('button'), styles.actionText]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, backgroundColor: palette.card },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, minWidth: 0, color: palette.text, fontFamily: fontFamilyFor('sans', 800) },
  body: { color: palette.text, fontFamily: fontFamilyFor('sans', 500) },
  close: { width: tapTarget.min, height: tapTarget.min, marginTop: -8, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  action: { alignSelf: 'flex-start', minHeight: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: smallPrimary, justifyContent: 'center' },
  actionText: { color: palette.onPrimary },
  pressed: { opacity: pressedOpacity },
});
