import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import { revealHaptic } from '@/lib/log-notifications';
import {
  REVEAL_GEOMETRY,
  STICKER_PX,
  bezierOf,
  channel,
  particlesEndMs,
  propsOf,
  type MotionLayer,
  type MotionProp,
  type MotionTrack,
  type Particle,
  type RevealMotion,
} from '@/lib/reveal-motion';
import { revealColors, revealGlows, stickerTheme } from '@/theme/theme';

type Node = Animated.AnimatedInterpolation<number | string>;
type AnimatedStyle = { opacity?: Node | Animated.AnimatedMultiplication; transform?: Record<string, Node>[] };

const TRANSFORM_KEY: Record<Exclude<MotionProp, 'opacity'>, string> = {
  x: 'translateX',
  y: 'translateY',
  scale: 'scale',
  scaleX: 'scaleX',
  scaleY: 'scaleY',
  rotate: 'rotate',
};
// CSS order: translate, then scale, then rotate.
const TRANSFORM_ORDER: MotionProp[] = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotate'];

function animation(v: Animated.Value, t: MotionTrack): Animated.CompositeAnimation {
  const [x1, y1, x2, y2] = bezierOf(t.easing);
  const easing = Easing.bezier(x1, y1, x2, y2);
  const to = (toValue: number, delay = 0) =>
    Animated.timing(v, { toValue, duration: t.duration, delay, easing, useNativeDriver: true });
  if (!t.loop) return to(1, t.delay);
  const cycle = t.loop === 'alternate' ? Animated.sequence([to(1), to(0)]) : to(1);
  return Animated.sequence([Animated.delay(t.delay), Animated.loop(cycle, { iterations: -1, resetBeforeIteration: t.loop === 'restart' })]);
}

function trackStyle(tracks: MotionTrack[] | undefined, value: (t: MotionTrack) => Animated.Value, k: number): AnimatedStyle {
  if (!tracks?.length) return {};
  let opacity: AnimatedStyle['opacity'];
  const transform: Record<string, Node>[] = [];
  for (const t of tracks) {
    const v = value(t);
    const props = propsOf(t);
    if (props.includes('opacity')) {
      const o = v.interpolate(channel(t, 'opacity'));
      opacity = opacity ? Animated.multiply(opacity, o) : o;
    }
    for (const p of TRANSFORM_ORDER) {
      if (!props.includes(p) || p === 'opacity') continue;
      const { inputRange, outputRange } = channel(t, p);
      const node =
        p === 'rotate'
          ? v.interpolate({ inputRange, outputRange: outputRange.map((n) => `${n}deg`) })
          : v.interpolate({ inputRange, outputRange: p === 'x' || p === 'y' ? outputRange.map((n) => n * k) : outputRange });
      transform.push({ [TRANSFORM_KEY[p]]: node });
    }
  }
  return { ...(opacity ? { opacity } : {}), ...(transform.length ? { transform } : {}) };
}

const NO_MOTION: RevealMotion = {
  tier: 'base',
  reduce: false,
  layers: {},
  particles: [],
  twinkle: false,
  haptic: null,
  totalMs: 0,
};

/**
 * Plays one reveal's motion (on the native driver) and its haptic, from mount. Give it a motion fixed for the card's
 * life: a new motion object plays again. The haptic fires at most once per mount whatever happens. Loops (the rare
 * find's halo pulse) run until the card goes; the particles' views are removed once they have all gone. Returns the
 * animated style of each layer and particle; `k` scales the prototype's pixels to the real sticker size.
 */
export function useRevealMotion(motionOrNull: RevealMotion | null, size: number) {
  const motion = motionOrNull ?? NO_MOTION;
  const k = size / STICKER_PX;
  const hapticFired = useRef(false);
  const [particlesOn, setParticlesOn] = useState(true);
  const run = useMemo(() => {
    const values = new Map<MotionTrack, Animated.Value>();
    const all = [...Object.values(motion.layers).flat(), ...motion.particles.map((p) => p.track)];
    for (const t of all) values.set(t, new Animated.Value(0));
    const value = (t: MotionTrack) => values.get(t)!;
    return { all, value };
  }, [motion]);

  useEffect(() => {
    if (!run.all.length) return;
    const anim = Animated.parallel(run.all.map((t) => animation(run.value(t), t)));
    anim.start();
    const timers: ReturnType<typeof setTimeout>[] = [];
    const haptic = motion.haptic;
    if (haptic && !hapticFired.current) {
      timers.push(
        setTimeout(() => {
          hapticFired.current = true;
          revealHaptic(haptic.style);
        }, haptic.atMs),
      );
    }
    if (motion.particles.length) {
      timers.push(setTimeout(() => setParticlesOn(false), particlesEndMs(motion)));
    }
    return () => {
      anim.stop();
      timers.forEach(clearTimeout);
    };
  }, [run, motion]);

  return useMemo(() => {
    const layer = (l: MotionLayer) => trackStyle(motion.layers[l], run.value, k);
    const particle = (p: Particle) => trackStyle([p.track], run.value, k);
    return { motion, layer, particle, k, particlesOn };
  }, [motion, run, k, particlesOn]);
}

export type RevealRun = ReturnType<typeof useRevealMotion>;

function Glow({ name, size }: { name: keyof typeof revealGlows; size: number }) {
  const id = `reveal-${name}`;
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          {revealGlows[name].map(([c, o, at]) => (
            <Stop key={at} offset={at} stopColor={c} stopOpacity={o} />
          ))}
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={`url(#${id})`} />
    </Svg>
  );
}

const STAR = '50,0 62,38 100,50 62,62 50,100 38,62 0,50 38,38';

function ParticleView({ p, k, style, center }: { p: Particle; k: number; style: AnimatedStyle; center: number }) {
  const px = (p.kind === 'dot' ? REVEAL_GEOMETRY.dot : p.kind === 'dust' ? REVEAL_GEOMETRY.dust : REVEAL_GEOMETRY.spark) * k;
  const colour = revealColors[p.color];
  const at = { left: center - px / 2, top: center - px / 2, width: px, height: px };
  return (
    <Animated.View style={[styles.abs, at, style]}>
      {p.kind === 'spark' || p.kind === 'twinkle' ? (
        <Svg width={px} height={px} viewBox="0 0 100 100">
          <Polygon points={STAR} fill={colour} />
        </Svg>
      ) : (
        <View style={{ width: px, height: px, borderRadius: px / 2, backgroundColor: colour }} />
      )}
    </Animated.View>
  );
}

/**
 * The sticker's stage on the reveal card: the glows, rings and postmark behind it, the art (`children`) popping
 * in, and the sparkles over it. Decorative and silent to VoiceOver (the card's text names the sticker); it
 * takes no touches, so Continue works from the first frame.
 */
export function RevealStage({
  run,
  late,
  size,
  children,
}: {
  run: RevealRun;
  /** Extras added after mount (lateShinyMotion's twinkles), drawn over the rest. */
  late?: RevealRun;
  size: number;
  children: ReactNode;
}) {
  const { motion } = run;
  const box = size * stickerTheme.burstScale;
  const c = box / 2;
  const { k } = run;
  const centred = (px: number) => ({ left: c - px / 2, top: c - px / 2, width: px, height: px });
  const glow = (name: 'glow' | 'halo' | 'goldGlow') =>
    motion.layers[name] ? (
      <Animated.View style={[styles.abs, centred(REVEAL_GEOMETRY[name === 'goldGlow' ? 'glow' : name] * k), run.layer(name)]}>
        <Glow name={name} size={REVEAL_GEOMETRY[name === 'goldGlow' ? 'glow' : name] * k} />
      </Animated.View>
    ) : null;
  const ring = (name: 'ring1' | 'ring2') => {
    if (!motion.layers[name]) return null;
    const px = REVEAL_GEOMETRY.ring * k;
    return (
      <Animated.View
        style={[
          styles.abs,
          styles.ring,
          centred(px),
          { borderRadius: px / 2, borderWidth: REVEAL_GEOMETRY.ringBorder * k },
          run.layer(name),
        ]}
      />
    );
  };
  const postmark = REVEAL_GEOMETRY.postmark * k;
  const inset = REVEAL_GEOMETRY.postmarkInset * k;

  return (
    <View
      style={{ width: box, height: box }}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="reveal-stage"
    >
      {glow('halo')}
      {glow('glow')}
      {glow('goldGlow')}
      {motion.layers.postmark ? (
        <Animated.View
          style={[styles.abs, styles.postmark, centred(postmark), { borderRadius: postmark / 2, borderWidth: 2 * k }, run.layer('postmark')]}
        >
          <View style={[styles.postmarkInner, { top: inset, left: inset, right: inset, bottom: inset, borderRadius: postmark / 2 - inset, borderWidth: 1.5 * k }]} />
        </Animated.View>
      ) : null}
      {ring('ring1')}
      {ring('ring2')}
      <Animated.View style={[StyleSheet.absoluteFill, styles.centre, run.layer('sticker')]}>
        <Animated.View style={run.layer('stickerInner')}>{children}</Animated.View>
      </Animated.View>
      {[run, late].map((r, j) =>
        r?.particlesOn
          ? r.motion.particles.map((p, i) => <ParticleView key={`${j}-${i}`} p={p} k={k} center={c} style={r.particle(p)} />)
          : null,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  centre: { alignItems: 'center', justifyContent: 'center' },
  ring: { borderColor: revealColors.gold },
  postmark: { borderStyle: 'dashed', borderColor: revealColors.copperLight },
  postmarkInner: { position: 'absolute', borderColor: revealColors.postmarkInner },
});
