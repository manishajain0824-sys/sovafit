// The choreography of the Happy New Year greeting (approved drawing): what moves where, and when. Pure data, so the
// screen only plays it. Places are in the drawing's frame (390 x 844 points) and times in milliseconds.
export const NEW_YEAR_FRAME = { width: 390, height: 844 };
/** The clock's length; the greeting starts to leave at NEW_YEAR_LEAVE_MS. */
export const NEW_YEAR_MS = 4400;
export const NEW_YEAR_LEAVE_MS = 4000;
/** The moment shown, unmoving, with Reduce Motion. */
export const NEW_YEAR_STILL_MS = 2980;

/** Values at each time in `t`: move (x, y), size (s, and sx across), turn (r, degrees) and visibility (o). */
export interface Frames {
  t: number[];
  x: number[];
  y: number[];
  s: number[];
  sx: number[];
  r: number[];
  o: number[];
}
type Pose = Partial<Omit<Record<keyof Frames, number>, 't'>>;

export interface Piece {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Which of the theme's five firework colours. */
  colour: number;
  front: boolean;
  frames: Frames;
}

const clamp = (u: number) => Math.min(1, Math.max(0, u));
const easeOut = (u: number) => 1 - (1 - clamp(u)) ** 3;
const expoOut = (u: number) => (u >= 1 ? 1 : 1 - 2 ** (-9 * clamp(u)));
const backOut = (u: number) => 1 + 2.4 * (clamp(u) - 1) ** 3 + 1.4 * (clamp(u) - 1) ** 2;

/** Samples `pose` from `start` to `end`; unseen before, and held at the last pose after. */
function track(start: number, end: number, steps: number, pose: (u: number, ms: number) => Pose): Frames {
  const frames: Frames = { t: [], x: [], y: [], s: [], sx: [], r: [], o: [] };
  const add = (t: number, p: Pose) => {
    if (frames.t.length && t <= frames.t[frames.t.length - 1]) return;
    frames.t.push(t);
    frames.x.push(p.x ?? 0);
    frames.y.push(p.y ?? 0);
    frames.s.push(p.s ?? 1);
    frames.sx.push(p.sx ?? 1);
    frames.r.push(p.r ?? 0);
    frames.o.push(p.o ?? 1);
  };
  const first = pose(0, start);
  if (start > 0) {
    add(0, { ...first, o: 0 });
    add(start - 1, { ...first, o: 0 });
  }
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const ms = start + (end - start) * u;
    add(ms, pose(u, ms));
  }
  add(NEW_YEAR_MS, pose(1, end));
  return frames;
}

function firework(cx: number, cy: number, radius: number, at: number, colours: [number, number], size: number): Piece[] {
  const pieces: Piece[] = [];
  const at0 = { x: cx, y: cy, front: false };
  // The shell on its way up.
  pieces.push({
    ...at0,
    w: 4 * size,
    h: 30 * size,
    colour: colours[0],
    frames: track(Math.max(1, at - 420), at, 8, (u) => ({ y: 300 * (1 - easeOut(u)), o: u >= 1 ? 0 : 0.9 })),
  });
  // A flash where it bursts.
  pieces.push({
    ...at0,
    w: 56 * size,
    h: 56 * size,
    colour: colours[1],
    frames: track(at, at + 380, 6, (u) => ({ s: 0.2 + 2 * easeOut(u), o: 0.55 * (1 - u) })),
  });
  const ring = (count: number, reach: number, w: number, h: number, colour: number, life: number, turn: number) => {
    for (let k = 0; k < count; k += 1) {
      const a = (Math.PI * 2 * k) / count + turn;
      pieces.push({
        ...at0,
        w: w * size,
        h: h * size,
        colour,
        frames: track(at, at + life, 10, (u) => {
          const d = radius * reach * expoOut(u);
          return {
            x: Math.cos(a) * d,
            y: Math.sin(a) * d + 34 * u * u,
            r: (a * 180) / Math.PI,
            sx: w > h ? 0.35 + 0.65 * Math.sin(Math.PI * clamp(u * 1.6)) : 1,
            o: u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45,
          };
        }),
      });
    }
  };
  ring(18, 1, 26, 5, colours[0], 1250, 0);
  ring(10, 0.62, 7, 7, colours[1], 1050, Math.PI / 10);
  return pieces;
}

// A repeatable scatter, so the drawing and the phone show the same confetti.
function scatter(seed: number) {
  let s = seed;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

function confetti(): Piece[] {
  const random = scatter(2027);
  const layers = [
    { count: 22, w: 5, h: 8, o: 0.45, fall: 520, front: false },
    { count: 18, w: 8, h: 13, o: 0.9, fall: 760, front: false },
    { count: 10, w: 11, h: 17, o: 1, fall: 1020, front: true },
  ];
  return layers.flatMap((layer) =>
    Array.from({ length: layer.count }, (_, i): Piece => {
      const start = 1300 + random() * 1900;
      const x = ((i + random()) / layer.count) * NEW_YEAR_FRAME.width;
      const sway = 12 + random() * 26;
      const phase = random() * Math.PI * 2;
      const spin = (random() - 0.5) * 900;
      const flips = 2 + random() * 3;
      return {
        x,
        y: -30,
        w: layer.w,
        h: layer.h,
        colour: Math.floor(random() * 5),
        front: layer.front,
        frames: track(start, NEW_YEAR_MS - 1, 14, (u) => {
          const seconds = (u * (NEW_YEAR_MS - start)) / 1000;
          return {
            x: sway * Math.sin(phase + seconds * 3),
            y: layer.fall * seconds * (1 - 0.1 * seconds),
            r: spin * u,
            sx: Math.cos(phase + u * flips * Math.PI * 2),
            o: layer.o,
          };
        }),
      };
    }),
  );
}

export function newYearPieces(): Piece[] {
  return [
    // Far away and faint, for depth.
    ...firework(318, 320, 52, 900, [4, 3], 0.55),
    ...firework(62, 390, 46, 1750, [2, 3], 0.55),
    // Close by.
    ...firework(86, 150, 100, 520, [0, 2], 1),
    ...firework(306, 120, 92, 1080, [2, 1], 1),
    ...firework(195, 96, 118, 1900, [1, 3], 1),
    ...firework(70, 250, 78, 2450, [4, 2], 1),
    ...firework(326, 262, 86, 2800, [0, 3], 1),
    ...confetti(),
  ];
}

/** The owl bounces up, then hops twice with its fist in the air. */
export const owlFrames = (): Frames =>
  track(350, 3100, 44, (_, ms) => {
    const up = backOut((ms - 350) / 750);
    const hop = (from: number, length: number, height: number) =>
      ms > from && ms < from + length ? -height * Math.sin((Math.PI * (ms - from)) / length) : 0;
    const wiggle = ms > 2050 && ms < 2850 ? 5 * Math.sin(((ms - 2050) / 800) * Math.PI * 4) : 0;
    return {
      y: 220 * (1 - up) + hop(2050, 420, 30) + hop(2500, 340, 16),
      s: 0.6 + 0.4 * up,
      r: wiggle,
      o: clamp((ms - 350) / 220),
    };
  });

/** Each figure of the year lands in turn. */
export const digitFrames = (index: number): Frames => {
  const start = 800 + index * 130;
  return track(start, start + 700, 14, (u) => ({
    y: 70 * (1 - backOut(u)),
    s: 0.3 + 0.7 * backOut(u),
    r: (index % 2 === 0 ? -14 : 14) * (1 - easeOut(u)),
    o: clamp(u * 3),
  }));
};

export const wordFrames = (line: number): Frames => {
  const start = 1600 + line * 170;
  return track(start, start + 550, 8, (u) => ({ y: 22 * (1 - easeOut(u)), o: easeOut(u) }));
};

/** The soft light behind the owl, swelling once as the year lands. */
export const glowFrames = (): Frames =>
  track(1, 2300, 24, (_, ms) => ({
    s: 0.55 + 0.45 * easeOut(ms / 900) + (ms > 1400 ? 0.14 * Math.sin((Math.PI * (ms - 1400)) / 900) : 0),
    o: easeOut(ms / 700),
  }));
