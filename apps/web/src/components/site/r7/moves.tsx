'use client';

import { useEffect } from 'react';

/**
 * The home page's three small one-time movements, each played once when it scrolls into view: the app phones rise, the
 * progress lines draw while their numbers count, and the sticker drops. Elements opt in with data-move="phones|draw|drop".
 * Nothing runs for visitors who ask for less motion or without IntersectionObserver, and without JavaScript nothing is
 * ever hidden (the starting state is only set here).
 */
export function Moves() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    const observers: IntersectionObserver[] = [];
    const frames: number[] = [];
    const count = (el: Element) => {
      el.querySelectorAll<HTMLElement>('[data-to]').forEach((n) => {
        const a = Number(n.dataset.from);
        const b = Number(n.dataset.to);
        const dp = Number(n.dataset.dp ?? 0);
        let start: number | null = null;
        const step = (t: number) => {
          start ??= t;
          const p = Math.min(1, (t - start) / 1200);
          n.textContent = (a + (b - a) * (1 - (1 - p) ** 3)).toFixed(dp);
          if (p < 1) frames.push(requestAnimationFrame(step));
        };
        frames.push(requestAnimationFrame(step));
      });
    };
    const once = (el: HTMLElement, amount: number, watch: Element, play?: (el: Element) => void) => {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * 0.8 && r.bottom > 0) return; // already in view: no movement
      el.dataset.state = 'wait';
      const o = new IntersectionObserver(
        (entries) => {
          if (!entries.some((x) => x.isIntersecting)) return;
          o.disconnect();
          el.dataset.state = 'go';
          play?.(el);
        },
        { threshold: amount },
      );
      o.observe(watch);
      observers.push(o);
    };
    document.querySelectorAll<HTMLElement>('[data-move="draw"]').forEach((e) => once(e, 0.6, e, count));
    document.querySelectorAll<HTMLElement>('[data-move="phones"]').forEach((e) => once(e, 0.25, e));
    document.querySelectorAll<HTMLElement>('[data-move="drop"]').forEach((e) => once(e, 0.75, e.parentElement ?? e));
    return () => {
      observers.forEach((o) => o.disconnect());
      frames.forEach(cancelAnimationFrame);
    };
  }, []);
  return null;
}
