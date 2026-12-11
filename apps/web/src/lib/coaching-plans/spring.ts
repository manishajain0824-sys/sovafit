/**
 * A critically damped spring (no overshoot): the carousel's arrows, keys and neighbour clicks glide to the next card
 * with it. Pure, so the physics is unit-tested; the rAF loop that drives it is in carousel.tsx.
 */
export type SpringState = { x: number; v: number };

/** Natural frequency (rad/s): about 0.45 s to settle. */
export const SPRING_OMEGA = 13;

/** One step of `dt` seconds toward `target`, exact for a critically damped spring (stable at any frame rate). */
export function springStep(s: SpringState, target: number, dt: number, omega = SPRING_OMEGA): SpringState {
  const d = s.x - target;
  const e = Math.exp(-omega * dt);
  const b = s.v + omega * d;
  return { x: target + (d + b * dt) * e, v: (s.v - omega * b * dt) * e };
}

export function springDone(s: SpringState, target: number): boolean {
  return Math.abs(s.x - target) < 0.5 && Math.abs(s.v) < 5;
}
