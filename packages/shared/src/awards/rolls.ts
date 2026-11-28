import { STICKERS } from './catalogue';

/** A random source returning [0, 1). The server passes a CSPRNG-backed one; tests pass a fixed one. */
export type Rng = () => number;

export const SHINY_CHANCE = 1 / 20;
/**
 * The chance of a random drop per qualifying workout. Since the one-sticker rule (product owner, 2026-11-28) a drop
 * takes the place of that workout's ladder animal instead of coming on top of it, so it is half what it was: the
 * animal run stays steady, and a drop still turns up for a regular client (3 workouts a week) about once every
 * 15 months until all three are found.
 */
export const DROP_CHANCE = 1 / 200;
/** The drop chance before the one-sticker rule, for workouts finished before its cutoff (award.ts oneStickerRule). */
export const DROP_CHANCE_BEFORE_ONE_STICKER = 1 / 100;

const DROPS = STICKERS.filter((s) => s.kind === 'drop').map((s) => s.key);

// `<=` so a roll of exactly the chance counts as a hit: the odds differ by one value in billions.
export function rollShiny(rng: Rng): boolean {
  return rng() <= SHINY_CHANCE;
}

/** A surprise drop among those not yet owned, or null (no hit, or all owned). `chance`: DROP_CHANCE unless given. */
export function rollDrop(rng: Rng, owned: ReadonlySet<string>, chance: number = DROP_CHANCE): string | null {
  const left = DROPS.filter((k) => !owned.has(k));
  if (left.length === 0 || rng() > chance) return null;
  return left[Math.min(left.length - 1, Math.floor(rng() * left.length))] ?? null;
}
