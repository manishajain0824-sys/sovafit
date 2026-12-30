// The Edit sheet's countdown (drawing-v16 frame 3): its own full-colour screen. "Get ready", "Round N starts in", 3-2-1
// in a ring, the reps now in force, Skip. No clock, dial, list or top bar, so no X and no Edit. It counts nowhere: the
// log stays paused until it ends or Skip is tapped (amrap-screen does that one save).
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, findNodeHandle, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { revealHaptic } from '@/lib/log-notifications';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { countdownNumber, ringFraction, skipLive, COUNTDOWN_STEP_MS, COUNTDOWN_FROM } from './amrap-logic';

const RING = 240;
const STROKE = 8;

export function AmrapCountdown({ round, reps, onDone, onSkip }: { round: number; reps: string; onDone: () => void; onSkip: () => void }) {
  const { logText, space } = useTheme();
  const [shownAt] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);
  const skipRef = useRef<ComponentRef<typeof Pressable>>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);
  // Short buzz as the countdown starts (plan and APPROVED.md).
  useEffect(() => {
    revealHaptic('light');
    // VoiceOver lands on Skip first.
    const handle = skipRef.current ? findNodeHandle(skipRef.current) : null;
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  }, []);
  useEffect(() => {
    const t = setInterval(() => setElapsed(Date.now() - shownAt), reduceMotion ? 250 : 100);
    return () => clearInterval(t);
  }, [shownAt, reduceMotion]);
  const n = countdownNumber(elapsed);
  // VoiceOver: each number is spoken (accessibilityLiveRegion is Android only); Skip comes first in reading order.
  useEffect(() => {
    if (n > 0) AccessibilityInfo.announceForAccessibility(`${n}`);
  }, [n]);
  useEffect(() => {
    if (n === 0) onDone();
  }, [n, onDone]);
  const r = (RING - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const ink = palette.onPrimary;
  return (
    <View testID="amrap-countdown" style={[styles.fill, { backgroundColor: palette.primary, padding: space[4] }]}>
      <View style={styles.top}>
        <Text maxFontSizeMultiplier={1.3} style={[logText('caption'), styles.caps, { color: ink }]}>Get ready</Text>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={[logText('sectionHeading'), styles.round, { color: ink }]}>{`Round ${round} starts in`}</Text>
      </View>
      <View style={styles.middle} accessible accessibilityLabel={`${Math.max(n, 1)}`}>
        <Svg width={RING} height={RING} style={styles.ring} accessibilityElementsHidden importantForAccessibility="no">
          <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={ink} strokeOpacity={0.3} strokeWidth={STROKE} fill="none" />
          <Circle testID="amrap-countdown-ring" cx={RING / 2} cy={RING / 2} r={r} stroke={ink} strokeWidth={STROKE} fill="none" strokeLinecap="round" strokeDasharray={`${c * ringFraction(COUNTDOWN_FROM * COUNTDOWN_STEP_MS - elapsed, reduceMotion)} ${c}`} rotation={-90} origin={`${RING / 2}, ${RING / 2}`} />
        </Svg>
        <Text testID="amrap-countdown-number" maxFontSizeMultiplier={1.1} style={[styles.number, { color: ink }]}>{Math.max(n, 1)}</Text>
      </View>
      <View style={styles.reps}>
        <Text maxFontSizeMultiplier={1.3} style={[logText('caption'), styles.caps, { color: ink }]}>Your reps</Text>
        <Text testID="amrap-countdown-reps" numberOfLines={3} ellipsizeMode="tail" maxFontSizeMultiplier={1.3} style={[logText('body'), styles.repsLine, { color: ink }]}>{reps}</Text>
      </View>
      <Pressable
        ref={skipRef}
        testID="amrap-countdown-skip"
        onPress={() => {
          if (skipLive(Date.now() - shownAt)) onSkip();
        }}
        accessibilityRole="button"
        accessibilityLabel="Skip"
        style={styles.skip}
      >
        <Text maxFontSizeMultiplier={1.3} style={[logText('button'), { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700) }]}>Skip</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'space-between' },
  top: { alignItems: 'center', gap: 8, paddingTop: 24 },
  caps: { letterSpacing: 1.5, textTransform: 'uppercase', fontFamily: fontFamilyFor('sans', 700) },
  round: { textAlign: 'center' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute' },
  number: { fontSize: 120, lineHeight: 140, fontFamily: fontFamilyFor('sans', 800), fontVariant: ['tabular-nums'] },
  reps: { alignItems: 'center', gap: 6 },
  repsLine: { textAlign: 'center', fontFamily: fontFamilyFor('sans', 700) },
  skip: { minHeight: 56, borderRadius: 28, backgroundColor: palette.onPrimary, alignItems: 'center', justifyContent: 'center' },
});
