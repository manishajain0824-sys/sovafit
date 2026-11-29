import { LEGEND_PILL, type RevealCardView } from './awards-logic';

/**
 * The sticker reveal's motion ("A, Pop" plus tier extras; PO-approved prototype, sovafit-ops
 * mockups/sticker-reveal-anim, 2026-11-28), as plain data: which layers move, when, and how. The component
 * (reveal-stage.tsx) only turns each track into an Animated timing on the native driver.
 *
 * Timings, keyframes and curves are copied from the prototype. Distances and sizes are in prototype pixels, where
 * the sticker is STICKER_PX wide; the component scales them to the real sticker size.
 */

export type RevealTier = 'base' | 'shiny' | 'rare' | 'legend' | 'landmark';

/** Which extra a reveal card gets. Dinosaurs, drops and plain specials get the base pop. */
export function revealTier(card: Pick<RevealCardView, 'type' | 'shiny' | 'pill'>): RevealTier {
  if (card.type === 'legend' || (card.type === 'special' && card.pill === LEGEND_PILL)) return 'legend';
  if (card.type === 'rare') return 'rare';
  if (card.type === 'landmark') return 'landmark';
  if (card.shiny) return 'shiny';
  return 'base';
}

/** CSS-style named curves, or a cubic-bezier(x1, y1, x2, y2). Applied over the whole track, like the prototype. */
export type MotionEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | readonly [number, number, number, number];

/** The bezier points of a named curve (CSS definitions). */
export function bezierOf(e: MotionEasing): readonly [number, number, number, number] {
  if (typeof e !== 'string') return e;
  switch (e) {
    case 'linear':
      return [0, 0, 1, 1];
    case 'ease-in':
      return [0.42, 0, 1, 1];
    case 'ease-out':
      return [0, 0, 0.58, 1];
    case 'ease-in-out':
      return [0.42, 0, 0.58, 1];
  }
}

/** Animated properties. rotate in degrees; x and y in prototype pixels. */
export type MotionProp = 'opacity' | 'scale' | 'scaleX' | 'scaleY' | 'rotate' | 'x' | 'y';
export const MOTION_PROPS: readonly MotionProp[] = ['opacity', 'scale', 'scaleX', 'scaleY', 'rotate', 'x', 'y'];
const REST: Record<MotionProp, number> = { opacity: 1, scale: 1, scaleX: 1, scaleY: 1, rotate: 0, x: 0, y: 0 };

export type MotionFrame = { offset: number } & Partial<Record<MotionProp, number>>;

export type MotionTrack = {
  delay: number;
  duration: number;
  easing: MotionEasing;
  frames: MotionFrame[];
  /** Repeats for as long as the card shows; 'restart' jumps back to the start, 'alternate' plays back and forth. */
  loop?: 'restart' | 'alternate';
};

/** Layers on the stage, back to front, plus the whole card (the landmark's jolt). */
export type MotionLayer =
  | 'halo'
  | 'glow'
  | 'goldGlow'
  | 'postmark'
  | 'ring1'
  | 'ring2'
  | 'sticker'
  | 'stickerInner'
  | 'screen'
  | 'headline'
  | 'pill'
  | 'fact';

/** Colour roles; theme.ts (revealColors) maps them to the reveal screen's colours. No pink (PO rule). */
export type ParticleColor = 'copper' | 'copperLight' | 'ivory' | 'sand' | 'gold' | 'goldLight' | 'goldDeep' | 'dust';
export type ParticleKind = 'spark' | 'dot' | 'dust' | 'twinkle';
export type Particle = { kind: ParticleKind; color: ParticleColor; track: MotionTrack };

export type RevealHaptic = { style: 'light' | 'medium' | 'heavy'; atMs: number };

export type RevealMotion = {
  tier: RevealTier;
  reduce: boolean;
  layers: Partial<Record<MotionLayer, MotionTrack[]>>;
  particles: Particle[];
  /** Shiny: the foil sweep runs (Foil) and the twinkles are in `particles`. */
  twinkle: boolean;
  /** The one haptic of the reveal; null for extras added after it (lateShinyMotion). */
  haptic: RevealHaptic | null;
  /** When the last non-looping movement ends. */
  totalMs: number;
};

/** The prototype's sticker width, the unit for every distance and size below. */
export const STICKER_PX = 156;
/** Layer sizes in prototype pixels (stage 216 px, halo 10 px past it). */
export const REVEAL_GEOMETRY = {
  glow: 216,
  halo: 236,
  ring: 170,
  ringBorder: 3,
  postmark: 196,
  postmarkInset: 8,
  spark: 12,
  dot: 6,
  dust: 14,
} as const;

/** When the popping sticker lands. */
export const REVEAL_LAND_MS = 360;
/** When the pop has settled (the landmark's stamp starts 20 ms later). */
const SETTLED_MS = 780;
const POP_EASE = [0.2, 0.7, 0.3, 1] as const;
const RING_EASE = [0.1, 0.6, 0.3, 1] as const;
const REDUCED_HAPTIC_MS = 200;

const COPPER: ParticleColor[] = ['copper', 'copperLight', 'ivory', 'ivory', 'sand'];
const GOLDS: ParticleColor[] = ['gold', 'ivory', 'goldLight', 'goldDeep'];
const TWINKLE_SPOTS: readonly (readonly [number, number])[] = [
  [-74, -60],
  [70, -70],
  [82, 30],
  [-84, 24],
  [-30, 86],
  [40, 84],
  [6, -92],
];

const HAPTIC_STYLE: Record<RevealTier, RevealHaptic['style']> = {
  base: 'light',
  shiny: 'light',
  rare: 'light',
  legend: 'heavy',
  landmark: 'medium',
};

/** A small seeded random source, so every reveal of a tier is the same (and testable). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The prototype's burst(): particles flying out from the centre (dust skims sideways along the bottom). */
function burst(
  rand: () => number,
  o: { n: number; colors: ParticleColor[]; at: number; dist: [number, number]; kind: 'spark' | 'dot' | 'dust' },
): Particle[] {
  const flat = o.kind === 'dust';
  const out: Particle[] = [];
  for (let i = 0; i < o.n; i++) {
    let ang = (i / o.n) * Math.PI * 2 + rand() * 0.5;
    if (flat) ang = (i % 2 ? 0 : Math.PI) + (rand() - 0.5) * 0.7;
    const d = o.dist[0] + rand() * (o.dist[1] - o.dist[0]);
    const x = Math.cos(ang) * d;
    const y = Math.sin(ang) * d * (flat ? 0.3 : 1) + (flat ? 60 : 0);
    const y0 = flat ? 60 : 0;
    const s = 0.6 + rand() * 0.7;
    const duration = Math.round(560 + rand() * 120);
    const delay = Math.round(o.at + rand() * 40);
    out.push({
      kind: o.kind,
      color: flat ? 'dust' : o.colors[i % o.colors.length],
      track: {
        delay,
        duration,
        easing: POP_EASE,
        frames: [
          { offset: 0, opacity: 0, x: 0, y: y0, scale: 0.2 },
          { offset: 0.3, opacity: 1, x: x * 0.6, y: y0 + (y - y0) * 0.6, scale: s },
          { offset: 1, opacity: 0, x, y, scale: s * 0.4 },
        ],
      },
    });
  }
  return out;
}

function twinkles(at: number): Particle[] {
  return TWINKLE_SPOTS.map(([x, y], i) => ({
    kind: 'twinkle',
    color: i % 2 ? 'ivory' : 'gold',
    track: {
      delay: at + i * 110,
      duration: 520,
      easing: 'ease-in-out',
      frames: [
        { offset: 0, opacity: 0, x, y, scale: 0, rotate: 0 },
        { offset: 0.5, opacity: 1, x, y, scale: 1.3, rotate: 45 },
        { offset: 1, opacity: 0, x, y, scale: 0, rotate: 90 },
      ],
    },
  }));
}

const fadeIn = (to: number, extra: Partial<Record<MotionProp, number>> = {}): MotionTrack => ({
  delay: 60,
  duration: 300,
  easing: 'ease-out',
  frames: [
    { offset: 0, opacity: 0, ...extra },
    { offset: 1, opacity: to, ...extra },
  ],
});

/** The prototype's textIn(): headline, pill and fact fade (and, with motion, rise 8 px) in turn, 60 ms apart. */
function textIn(at: number, reduce: boolean): Pick<RevealMotion['layers'], 'headline' | 'pill' | 'fact'> {
  const track = (i: number): MotionTrack[] => [
    {
      delay: at + i * 60,
      duration: 280,
      easing: 'ease-out',
      frames: reduce
        ? [
            { offset: 0, opacity: 0 },
            { offset: 1, opacity: 1 },
          ]
        : [
            { offset: 0, opacity: 0, y: 8 },
            { offset: 1, opacity: 1, y: 0 },
          ],
    },
  ];
  return { headline: track(0), pill: track(1), fact: track(2) };
}

/**
 * Reduce Motion (UI rules §11: opacity only, nothing scales or moves): a 0.3 s fade; the tier's accents fade in at
 * their resting size and hold still; one haptic at 0.2 s.
 */
function reducedMotion(tier: RevealTier): RevealMotion {
  const layers: RevealMotion['layers'] = {
    sticker: [fadeIn(1)],
    glow: [fadeIn(0.8)],
    ...textIn(REDUCED_HAPTIC_MS, true),
  };
  if (tier === 'rare') layers.halo = [fadeIn(1)];
  if (tier === 'legend') {
    layers.goldGlow = [fadeIn(1)];
    layers.ring1 = [fadeIn(0.6, { scale: 1.12 })];
  }
  if (tier === 'landmark') layers.postmark = [fadeIn(0.5)];
  return finish({ tier, reduce: true, layers, particles: [], twinkle: false, haptic: { style: HAPTIC_STYLE[tier], atMs: REDUCED_HAPTIC_MS } });
}

/** The motion for one reveal card. */
export function revealMotion(tier: RevealTier, reduce: boolean): RevealMotion {
  if (reduce) return reducedMotion(tier);
  const land = REVEAL_LAND_MS;
  const rand = seeded(0x5eed + tier.length);
  const layers: RevealMotion['layers'] = {
    sticker: [
      {
        delay: 60,
        duration: 720,
        easing: POP_EASE,
        frames: [
          { offset: 0, opacity: 0, scale: 0, rotate: -14 },
          { offset: 0.42, opacity: 1, scale: 1.16, rotate: 5 },
          { offset: 0.64, scale: 0.95, rotate: -3 },
          { offset: 0.82, scale: 1.02, rotate: 1.2 },
          { offset: 1, opacity: 1, scale: 1, rotate: 0 },
        ],
      },
    ],
    glow: [
      {
        delay: 60,
        duration: 450,
        easing: 'ease-out',
        frames: [
          { offset: 0, opacity: 0, scale: 0.3 },
          { offset: 1, opacity: 0.9, scale: 1 },
        ],
      },
    ],
    ...textIn(SETTLED_MS - 120, false),
  };
  const particles: Particle[] = [
    ...burst(rand, { n: tier === 'legend' ? 6 : 12, colors: COPPER, at: land - 60, dist: [70, 110], kind: 'spark' }),
    ...burst(rand, { n: 6, colors: COPPER, at: land - 40, dist: [50, 90], kind: 'dot' }),
  ];
  let hapticAt = land;

  if (tier === 'shiny') particles.push(...twinkles(land + 100));
  if (tier === 'rare') {
    layers.halo = [
      {
        delay: land - 120,
        duration: 600,
        easing: 'ease-out',
        frames: [
          { offset: 0, opacity: 0, scale: 0.6 },
          { offset: 0.6, opacity: 1, scale: 1.05 },
          { offset: 1, opacity: 1, scale: 1 },
        ],
      },
      {
        delay: land + 480,
        duration: 1400,
        easing: 'ease-in-out',
        loop: 'alternate',
        frames: [
          { offset: 0, scale: 1 },
          { offset: 1, scale: 1.07 },
        ],
      },
    ];
  }
  if (tier === 'legend') {
    layers.goldGlow = [
      {
        delay: land - 80,
        duration: 400,
        easing: 'ease-out',
        frames: [
          { offset: 0, opacity: 0 },
          { offset: 1, opacity: 1 },
        ],
      },
    ];
    const ring = (delay: number, from: number, to: number): MotionTrack => ({
      delay,
      duration: 700,
      easing: RING_EASE,
      frames: [
        { offset: 0, opacity: from, scale: 0.55 },
        { offset: 1, opacity: 0, scale: to },
      ],
    });
    layers.ring1 = [ring(land - 40, 1, 1.9)];
    layers.ring2 = [ring(land + 90, 0.9, 1.6)];
    particles.push(...burst(rand, { n: 14, colors: GOLDS, at: land - 20, dist: [80, 125], kind: 'spark' }));
  }
  if (tier === 'landmark') {
    const stamp = SETTLED_MS + 20;
    layers.stickerInner = [
      {
        delay: stamp,
        duration: 300,
        easing: 'ease-in',
        frames: [
          { offset: 0, scaleX: 1, scaleY: 1, y: 0 },
          { offset: 0.35, scaleX: 1.12, scaleY: 1.12, y: -6 },
          { offset: 0.55, scaleX: 0.9, scaleY: 0.86, y: 3 },
          { offset: 0.78, scaleX: 1.02, scaleY: 1.02, y: 0 },
          { offset: 1, scaleX: 1, scaleY: 1, y: 0 },
        ],
      },
    ];
    layers.screen = [
      {
        delay: stamp + 165,
        duration: 180,
        easing: 'ease-out',
        frames: [
          { offset: 0, y: 0 },
          { offset: 0.25, y: 3 },
          { offset: 0.55, y: -2 },
          { offset: 1, y: 0 },
        ],
      },
    ];
    layers.postmark = [
      {
        delay: stamp + 150,
        duration: 400,
        easing: 'ease-out',
        frames: [
          { offset: 0, opacity: 0, scale: 1.25, rotate: -10 },
          { offset: 0.4, opacity: 0.85, scale: 1, rotate: 0 },
          { offset: 1, opacity: 0.45, scale: 1, rotate: 0 },
        ],
      },
    ];
    particles.push(...burst(rand, { n: 8, colors: [], at: stamp + 165, dist: [70, 95], kind: 'dust' }));
    hapticAt = stamp + 165;
  }

  return finish({ tier, reduce: false, layers, particles, twinkle: tier === 'shiny', haptic: { style: HAPTIC_STYLE[tier], atMs: hapticAt } });
}

function finish(m: Omit<RevealMotion, 'totalMs'>): RevealMotion {
  const tracks = [...Object.values(m.layers).flat(), ...m.particles.map((p) => p.track)];
  return { ...m, totalMs: Math.max(0, ...tracks.map(trackEndMs)) };
}

/**
 * A ladder card already showing whose animal the server then makes shiny (same card, so it isn't remounted): the
 * twinkles only, from now, with no pop and no second haptic. The foil comes from the sticker's own `shiny`. Null for
 * any other change, and with Reduce Motion (the foil then shows still).
 */
export function lateShinyMotion(mountTier: RevealTier, nowTier: RevealTier, reduce: boolean): RevealMotion | null {
  if (reduce || mountTier !== 'base' || nowTier !== 'shiny') return null;
  return finish({ tier: 'shiny', reduce, layers: {}, particles: twinkles(0), twinkle: true, haptic: null });
}

/** When the last particle has gone, so its views can be removed; 0 with none. */
export function particlesEndMs(m: RevealMotion): number {
  return Math.max(0, ...m.particles.map((p) => trackEndMs(p.track)));
}

/** When a track stops moving; a looping track never does, so it doesn't count toward the run. */
export function trackEndMs(t: MotionTrack): number {
  return t.loop ? 0 : t.delay + t.duration;
}

/**
 * One property of a track as an interpolation over its progress (0 to 1): the frames that set it, with its resting
 * value at either end when the first or last frame leaves it out (as the Web Animations API does).
 */
export function channel(t: MotionTrack, prop: MotionProp): { inputRange: number[]; outputRange: number[] } {
  const set = t.frames.filter((f) => f[prop] !== undefined);
  const inputRange = set.map((f) => f.offset);
  const outputRange = set.map((f) => f[prop]!);
  if (inputRange[0] !== 0) {
    inputRange.unshift(0);
    outputRange.unshift(REST[prop]);
  }
  if (inputRange[inputRange.length - 1] !== 1) {
    inputRange.push(1);
    outputRange.push(REST[prop]);
  }
  return { inputRange, outputRange };
}

/** The properties a track moves. */
export function propsOf(t: MotionTrack): MotionProp[] {
  return MOTION_PROPS.filter((p) => t.frames.some((f) => f[p] !== undefined));
}
