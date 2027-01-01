// "Happy New Year" over Today (approved drawing), for about four seconds: fireworks, the year, the coach owl in a party
// hat, confetti, the client's first name and a short tune. A tap closes it (and stops the tune). With Reduce Motion it is one still picture that fades in
// and out. What moves is listed in lib/new-year-show; this file only plays it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useReduceMotionSetting } from '@/components/ui';
import { NEW_YEAR_KEY } from '@/lib/device-cache-keys';
import { greetingAlreadyDone, newYearLines, newYearToShow } from '@/lib/new-year-logic';
import {
  NEW_YEAR_FRAME,
  NEW_YEAR_LEAVE_MS,
  NEW_YEAR_MS,
  NEW_YEAR_STILL_MS,
  digitFrames,
  glowFrames,
  newYearPieces,
  owlFrames,
  wordFrames,
  type Frames,
} from '@/lib/new-year-show';
import { playNewYearTune } from '@/lib/new-year-sound';
import { useSession } from '@/lib/session';
import { readCachedFirstName } from '@/lib/today-api';
import { useWelcomeState } from '@/lib/welcome-gate';
import { fontFamilyFor } from '@/theme/fonts';
import { NEW_YEAR_COLOURS } from '@/theme/new-year-colours';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import owlImage from '../../assets/images/sova/coach-new-year.png';

const FADE_IN_MS = 350;
const FADE_OUT_MS = 400;

interface Greeted {
  year: number;
  name: string | null;
}

/** `onDone` is called once the greeting has gone, whether it ran out or was tapped away. */
export function NewYearGreeting({ onDone }: { onDone?: (year: number) => void }) {
  const { session, workspace } = useSession();
  const { showing: welcoming } = useWelcomeState();
  const pathname = usePathname();
  const userId = session?.user.id ?? null;
  // Only a client, on Today, once the welcome has gone: never over a workout or a form.
  const ready = userId !== null && workspace !== null && !welcoming && pathname === '/today';
  const [greeted, setGreeted] = useState<Greeted | null>(null);
  const [foreground, setForeground] = useState(0);

  // The app may have stayed open since 31 December: look again each time it comes back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setForeground((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    // If the phone can't say whether it already played, it stays quiet rather than repeat.
    void (async () => {
      const saved = await AsyncStorage.getItem(NEW_YEAR_KEY);
      const shown = saved === null ? null : Number(saved);
      const now = new Date();
      // Greeted in an earlier session (or not 1 January): tell whoever waits for it (the year recap offer).
      if (greetingAlreadyDone(now, shown)) {
        if (alive) onDone?.(now.getFullYear());
        return;
      }
      const year = newYearToShow(now, shown);
      if (year === null) return;
      const name = await readCachedFirstName(userId).catch(() => null);
      if (!alive) return;
      setGreeted({ year, name });
      await AsyncStorage.setItem(NEW_YEAR_KEY, String(year));
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [ready, userId, foreground, onDone]);

  const close = useCallback(() => {
    setGreeted(null);
    if (greeted) onDone?.(greeted.year);
  }, [greeted, onDone]);
  return greeted === null || userId === null ? null : <Greeting {...greeted} onDone={close} />;
}

function Greeting({ year, name, onDone }: Greeted & { onDone: () => void }) {
  const reduceMotion = useReduceMotionSetting();
  const { width, height } = useWindowDimensions();
  const { scheme } = useTheme();
  const colours = NEW_YEAR_COLOURS[scheme];
  const clock = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  const quiet = useRef<(() => void) | null>(null);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    Animated.timing(opacity, { toValue: 0, duration: FADE_OUT_MS, useNativeDriver: true }).start(onDone);
  }, [opacity, onDone]);
  // The timer must not restart if the caller passes a new onDone while it runs.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  // A tap stops the tune at once; left alone, it rings out as the picture fades.
  const skip = useCallback(() => {
    quiet.current?.();
    leave();
  }, [leave]);

  // With the picture, also when it is still (Reduce Motion is about movement; sounds follow the silent switch).
  const shown = reduceMotion !== null;
  useEffect(() => {
    if (!shown) return;
    const stop = playNewYearTune();
    quiet.current = stop;
    return stop;
  }, [shown]);

  useEffect(() => {
    if (reduceMotion === null) return;
    Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, useNativeDriver: true }).start();
    if (reduceMotion) clock.setValue(NEW_YEAR_STILL_MS);
    else Animated.timing(clock, { toValue: NEW_YEAR_MS, duration: NEW_YEAR_MS, easing: (v) => v, useNativeDriver: true }).start();
    const end = setTimeout(() => leaveRef.current(), NEW_YEAR_LEAVE_MS);
    return () => clearTimeout(end);
  }, [reduceMotion, clock, opacity]);

  // Places are scaled from the drawing's frame; sizes by its width, so nothing is squashed.
  const sx = width / NEW_YEAR_FRAME.width;
  const sy = height / NEW_YEAR_FRAME.height;
  const show = useMemo(() => {
    const play = (f: Frames) => {
      const at = (values: number[]) => clock.interpolate({ inputRange: f.t, outputRange: values, extrapolate: 'clamp' });
      return {
        opacity: at(f.o),
        transform: [
          { translateX: at(f.x.map((v) => v * sx)) },
          { translateY: at(f.y.map((v) => v * sx)) },
          { rotate: clock.interpolate({ inputRange: f.t, outputRange: f.r.map((v) => `${v}deg`), extrapolate: 'clamp' }) },
          { scaleX: at(f.s.map((v, i) => v * f.sx[i])) },
          { scaleY: at(f.s) },
        ],
      };
    };
    const pieces = newYearPieces().map((p, i) => ({
      key: i,
      front: p.front,
      colour: p.colour,
      box: {
        position: 'absolute' as const,
        left: p.x * sx - (p.w * sx) / 2,
        top: p.y * sy - (p.h * sx) / 2,
        width: p.w * sx,
        height: p.h * sx,
        borderRadius: (p.w === p.h ? p.w / 2 : Math.min(p.w, p.h) / 2.4) * sx,
      },
      motion: play(p.frames),
    }));
    return {
      pieces,
      glow: play(glowFrames()),
      owl: play(owlFrames()),
      digits: String(year).split('').map((figure, i) => ({ figure, motion: play(digitFrames(i)) })),
      words: newYearLines(name).map((text, i) => ({ text, motion: play(wordFrames(i)) })),
    };
  }, [clock, year, name, sx, sy]);

  if (reduceMotion === null) return null;
  const confetti = (front: boolean) =>
    show.pieces
      .filter((p) => p.front === front)
      .map((p) => <Animated.View key={p.key} style={[p.box, { backgroundColor: colours.fireworks[p.colour] }, p.motion]} />);
  const glowSize = 480 * sx;
  const owlSize = 230 * sx;

  return (
    <Animated.View testID="new-year-greeting" accessibilityViewIsModal style={[StyleSheet.absoluteFill, styles.cover, { opacity }]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={skip}
        accessibilityRole="button"
        accessibilityLabel={`${newYearLines(name).join(' ')} ${year}. Tap to skip`}
      >
        <Animated.View style={[{ position: 'absolute', left: width / 2 - glowSize / 2, top: 420 * sy - glowSize / 2 }, show.glow]}>
          <Svg width={glowSize} height={glowSize} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id="new-year-glow" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={colours.glow} stopOpacity="0.4" />
                <Stop offset="0.5" stopColor={colours.glow} stopOpacity="0.15" />
                <Stop offset="1" stopColor={colours.glow} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#new-year-glow)" />
          </Svg>
        </Animated.View>
        {confetti(false)}
        <View style={[styles.year, { top: 135 * sy }]}>
          {show.digits.map(({ figure, motion }, i) => (
            <Animated.View key={i} style={[{ width: 78 * sx }, motion]}>
              {/* A darker copy just below gives the figure its depth. */}
              <Text allowFontScaling={false} style={[styles.figure, { fontSize: 128 * sx, lineHeight: 140 * sx, color: colours.digitShade, top: 5 * sx }]}>
                {figure}
              </Text>
              <Text allowFontScaling={false} style={[styles.figure, styles.face, { fontSize: 128 * sx, lineHeight: 140 * sx, color: colours.digit }]}>
                {figure}
              </Text>
            </Animated.View>
          ))}
        </View>
        <Animated.View style={[{ position: 'absolute', left: width / 2 - owlSize / 2, top: 310 * sy, width: owlSize, height: owlSize }, show.owl]}>
          <Image source={owlImage} style={{ width: owlSize, height: owlSize }} />
          <Svg
            style={{ position: 'absolute', left: 73 * sx, top: -56 * sx, transform: [{ rotate: '8deg' }] }}
            width={84 * sx}
            height={92 * sx}
            viewBox="0 0 84 92"
          >
            <Path d="M42 12L72 82Q42 94 12 82Z" fill={colours.fireworks[4]} />
            <Path d="M31 38L55 44L60 56L26 47Z M21 59L65 70L70 80L16 70Z" fill={colours.fireworks[2]} />
            <Circle cx="42" cy="12" r="10" fill={colours.fireworks[2]} />
            <Path d="M12 82Q42 94 72 82" stroke={colours.hatBrim} strokeWidth="6" fill="none" strokeLinecap="round" />
          </Svg>
        </Animated.View>
        <Animated.Text maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit style={[styles.line, styles.hello, { top: 570 * sy }, show.words[0].motion]}>
          {show.words[0].text}
        </Animated.Text>
        <Animated.Text maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit style={[styles.line, styles.name, { top: 620 * sy }, show.words[1].motion]}>
          {show.words[1].text}
        </Animated.Text>
        {confetti(true)}
        <Text maxFontSizeMultiplier={1.4} style={styles.skip}>
          Tap to skip
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { backgroundColor: palette.bg },
  year: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center' },
  figure: { textAlign: 'center', fontFamily: fontFamilyFor('sans', 800) },
  face: { position: 'absolute', left: 0, right: 0, top: 0 },
  line: { position: 'absolute', left: 20, right: 20, textAlign: 'center' },
  hello: { fontFamily: fontFamilyFor('serif', 700), fontSize: 36, lineHeight: 46, color: palette.text },
  name: { fontFamily: fontFamilyFor('sans', 800), fontSize: 44, lineHeight: 54, color: palette.accentText },
  skip: { position: 'absolute', left: 0, right: 0, bottom: 44, textAlign: 'center', fontFamily: fontFamilyFor('sans', 500), fontSize: 15, color: palette.text3 },
});
