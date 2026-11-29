import { describe, expect, it } from 'vitest';
import { LEGEND_PILL, NEW_PILL } from './awards-logic';
import {
  REVEAL_LAND_MS,
  channel,
  lateShinyMotion,
  particlesEndMs,
  propsOf,
  revealMotion,
  revealTier,
  trackEndMs,
  type RevealTier,
} from './reveal-motion';

const card = (over: Partial<{ type: string; shiny: boolean; pill: string | null }> = {}) =>
  ({ type: 'ladder', shiny: false, pill: NEW_PILL, ...over }) as Parameters<typeof revealTier>[0];

const TIERS: RevealTier[] = ['base', 'shiny', 'rare', 'legend', 'landmark'];

describe('revealTier', () => {
  it('a plain ladder animal (or a dinosaur) gets the base pop', () => {
    expect(revealTier(card())).toBe('base');
  });
  it('a shiny animal gets the shiny extra', () => {
    expect(revealTier(card({ shiny: true }))).toBe('shiny');
  });
  it('rare find, Legend and landmark cards get their own extras', () => {
    expect(revealTier(card({ type: 'rare' }))).toBe('rare');
    expect(revealTier(card({ type: 'legend', pill: LEGEND_PILL }))).toBe('legend');
    expect(revealTier(card({ type: 'landmark', pill: null }))).toBe('landmark');
  });
  it('a gold special sticker (LEGEND pill) gets the Legend extra; other specials and drops the base pop', () => {
    expect(revealTier(card({ type: 'special', pill: LEGEND_PILL }))).toBe('legend');
    expect(revealTier(card({ type: 'special' }))).toBe('base');
    expect(revealTier(card({ type: 'drop' }))).toBe('base');
  });
});

describe('revealMotion: the Pop (prototype option A)', () => {
  const m = revealMotion('base', false);

  it('springs the sticker from scale 0 with overshoot and a wobble, 60 ms in, over 720 ms', () => {
    const [pop] = m.layers.sticker ?? [];
    expect(pop).toMatchObject({ delay: 60, duration: 720, easing: [0.2, 0.7, 0.3, 1] });
    expect(channel(pop, 'scale').outputRange).toEqual([0, 1.16, 0.95, 1.02, 1]);
    expect(channel(pop, 'rotate').outputRange).toEqual([-14, 5, -3, 1.2, 0]);
    expect(channel(pop, 'scale').inputRange).toEqual([0, 0.42, 0.64, 0.82, 1]);
    expect(channel(pop, 'opacity')).toEqual({ inputRange: [0, 0.42, 1], outputRange: [0, 1, 1] });
  });

  it('lands at 0.36 s with a Light haptic, and runs about 1.1 s', () => {
    expect(REVEAL_LAND_MS).toBe(360);
    expect(m.haptic).toEqual({ style: 'light', atMs: 360 });
    expect(m.totalMs).toBeGreaterThanOrEqual(1000);
    expect(m.totalMs).toBeLessThanOrEqual(1150);
  });

  it('bursts 12 copper/ivory sparkles and 6 dots, and fades the copper glow in', () => {
    expect(m.particles.filter((p) => p.kind === 'spark')).toHaveLength(12);
    expect(m.particles.filter((p) => p.kind === 'dot')).toHaveLength(6);
    const colours = new Set(m.particles.map((p) => p.color));
    for (const c of colours) expect(['copper', 'copperLight', 'ivory', 'sand']).toContain(c);
    expect(m.layers.glow?.[0]).toMatchObject({ delay: 60, duration: 450 });
  });

  it('is the same every time (no random jitter at run time)', () => {
    expect(revealMotion('base', false)).toEqual(m);
  });

  it('has no tier extras and nothing that loops', () => {
    expect(m.layers.halo).toBeUndefined();
    expect(m.layers.ring1).toBeUndefined();
    expect(m.layers.postmark).toBeUndefined();
    expect(m.twinkle).toBe(false);
    expect(Object.values(m.layers).flat().some((t) => t?.loop)).toBe(false);
  });
});

describe('revealMotion: tier extras', () => {
  it('Shiny adds seven twinkles after landing (the foil sweep is the Foil component)', () => {
    const m = revealMotion('shiny', false);
    expect(m.twinkle).toBe(true);
    const tw = m.particles.filter((p) => p.kind === 'twinkle');
    expect(tw).toHaveLength(7);
    expect(tw[0].track.delay).toBe(REVEAL_LAND_MS + 100);
    expect(tw.map((p) => p.color)).toEqual(['gold', 'ivory', 'gold', 'ivory', 'gold', 'ivory', 'gold']);
  });

  it('Rare find grows a teal-blue halo and keeps it pulsing', () => {
    const m = revealMotion('rare', false);
    const [grow, pulse] = m.layers.halo ?? [];
    expect(grow).toMatchObject({ delay: 240, duration: 600 });
    expect(pulse).toMatchObject({ delay: 840, duration: 1400, loop: 'alternate' });
    expect(channel(pulse, 'scale').outputRange).toEqual([1, 1.07]);
    expect(m.haptic?.style).toBe('light');
  });

  it('Legend fires two gold ring bursts, gold sparkles and a Heavy haptic', () => {
    const m = revealMotion('legend', false);
    expect(m.layers.ring1?.[0]).toMatchObject({ delay: 320, duration: 700 });
    expect(m.layers.ring2?.[0]).toMatchObject({ delay: 450, duration: 700 });
    expect(m.layers.goldGlow?.[0]).toMatchObject({ delay: 280, duration: 400 });
    expect(m.particles.filter((p) => p.kind === 'spark' && p.color.startsWith('gold')).length).toBeGreaterThan(0);
    // Legend swaps some copper sparkles for the gold ones: 6 copper + 14 gold.
    expect(m.particles.filter((p) => p.kind === 'spark')).toHaveLength(20);
    expect(m.haptic).toEqual({ style: 'heavy', atMs: 360 });
    expect(m.totalMs).toBeGreaterThan(revealMotion('base', false).totalMs);
  });

  it('Landmark stamps down after the pop: squash, a jolt, a postmark ring, dust and a Medium haptic', () => {
    const m = revealMotion('landmark', false);
    const stamp = 800;
    expect(m.layers.stickerInner?.[0]).toMatchObject({ delay: stamp, duration: 300 });
    expect(channel(m.layers.stickerInner![0], 'scaleY').outputRange).toContain(0.86);
    expect(m.layers.screen?.[0]).toMatchObject({ delay: stamp + 165, duration: 180 });
    expect(m.layers.postmark?.[0]).toMatchObject({ delay: stamp + 150, duration: 400 });
    expect(m.particles.filter((p) => p.kind === 'dust')).toHaveLength(8);
    expect(m.haptic).toEqual({ style: 'medium', atMs: stamp + 165 });
    expect(m.totalMs).toBeGreaterThanOrEqual(stamp + 400);
  });
});

describe('revealMotion: Reduce Motion', () => {
  it.each(TIERS)('%s: a 0.3 s fade only (UI rules §11: nothing scales or moves), no particles or loops, one haptic at 0.2 s', (tier) => {
    const m = revealMotion(tier, true);
    const [fade] = m.layers.sticker ?? [];
    expect(fade).toMatchObject({ delay: 60, duration: 300 });
    expect(channel(fade, 'opacity').outputRange).toEqual([0, 1]);
    expect(propsOf(fade)).toEqual(['opacity']);
    for (const t of Object.values(m.layers).flat()) {
      for (const p of propsOf(t).filter((x) => x !== 'opacity')) expect(new Set(channel(t, p).outputRange).size).toBe(1);
    }
    expect(m.particles).toEqual([]);
    expect(m.twinkle).toBe(false);
    expect(Object.values(m.layers).flat().some((t) => t?.loop)).toBe(false);
    expect(m.layers.screen).toBeUndefined();
    expect(m.haptic?.atMs).toBe(200);
    expect(m.totalMs).toBeLessThanOrEqual(600);
  });

  it('keeps the tier accents, shown still', () => {
    expect(channel(revealMotion('rare', true).layers.halo![0], 'opacity').outputRange).toEqual([0, 1]);
    const legend = revealMotion('legend', true);
    expect(channel(legend.layers.ring1![0], 'scale').outputRange).toEqual([1.12, 1.12]);
    expect(channel(legend.layers.ring1![0], 'opacity').outputRange).toEqual([0, 0.6]);
    expect(legend.haptic?.style).toBe('heavy');
    expect(channel(revealMotion('landmark', true).layers.postmark![0], 'opacity').outputRange).toEqual([0, 0.5]);
  });
});

describe('channel / trackEndMs', () => {
  it('fills a property missing from an end frame with its resting value', () => {
    const t = { delay: 0, duration: 100, easing: 'linear' as const, frames: [{ offset: 0, opacity: 0 }, { offset: 0.5, scale: 2 }, { offset: 1 }] };
    expect(channel(t, 'scale')).toEqual({ inputRange: [0, 0.5, 1], outputRange: [1, 2, 1] });
    expect(channel(t, 'opacity')).toEqual({ inputRange: [0, 1], outputRange: [0, 1] });
  });
  it('a track ends at delay + duration; a looping one never counts toward the run', () => {
    expect(trackEndMs({ delay: 40, duration: 100, easing: 'linear', frames: [] })).toBe(140);
    expect(trackEndMs({ delay: 40, duration: 100, easing: 'linear', frames: [], loop: 'alternate' })).toBe(0);
  });
});

describe('the card text after landing', () => {
  it('headline, pill and fact fade up 120 ms before the pop settles, 60 ms apart (prototype textIn)', () => {
    const m = revealMotion('base', false);
    expect(m.layers.headline?.[0]).toMatchObject({ delay: 660, duration: 280 });
    expect(m.layers.pill?.[0]).toMatchObject({ delay: 720, duration: 280 });
    expect(m.layers.fact?.[0]).toMatchObject({ delay: 780, duration: 280 });
    expect(channel(m.layers.headline![0], 'y').outputRange).toEqual([8, 0]);
    expect(channel(m.layers.headline![0], 'opacity').outputRange).toEqual([0, 1]);
  });
  it('with Reduce Motion they only fade, from 0.2 s', () => {
    const m = revealMotion('legend', true);
    expect(m.layers.headline?.[0]).toMatchObject({ delay: 200, duration: 280 });
    expect(propsOf(m.layers.headline![0])).toEqual(['opacity']);
  });
});

describe('particlesEndMs', () => {
  it('is when the last particle has gone (so the views can unmount)', () => {
    const m = revealMotion('base', false);
    expect(particlesEndMs(m)).toBe(Math.max(...m.particles.map((p) => p.track.delay + p.track.duration)));
    expect(particlesEndMs(revealMotion('base', true))).toBe(0);
  });
});

describe('lateShinyMotion: no replay when the server makes a shown animal shiny', () => {
  it('adds only the twinkles, starting now, with no haptic and no pop', () => {
    const late = lateShinyMotion('base', 'shiny', false)!;
    expect(late.haptic).toBeNull();
    expect(late.layers).toEqual({});
    expect(late.particles.every((p) => p.kind === 'twinkle')).toBe(true);
    expect(late.particles).toHaveLength(7);
    expect(late.particles[0].track.delay).toBe(0);
  });
  it('nothing for any other change, or with Reduce Motion (the foil shows still)', () => {
    expect(lateShinyMotion('base', 'base', false)).toBeNull();
    expect(lateShinyMotion('shiny', 'shiny', false)).toBeNull();
    expect(lateShinyMotion('shiny', 'base', false)).toBeNull();
    expect(lateShinyMotion('base', 'shiny', true)).toBeNull();
  });
  it('a full reveal has exactly one haptic', () => {
    expect(revealMotion('shiny', false).haptic).not.toBeNull();
  });
});
