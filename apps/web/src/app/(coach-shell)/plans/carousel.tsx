'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '@/components/ui/cx';
import { springDone, springStep, type SpringState } from '@/lib/coaching-plans/spring';
import styles from './plans-stage.module.css';

/** A card never gets narrower than this when all of them are shown whole side by side. */
const FIT_MIN = 300;
const MAX_CARD = 470;
const GAP_RATIO = 0.022;

export type CarouselLayout = { fit: boolean; card: number; gap: number; pad: number };

/**
 * How `count` cards sit in a viewport `width` px wide: whole and side by side when each can be at least FIT_MIN wide
 * (wide screens, up to three packages), otherwise one large centred card with its neighbours peeking in.
 */
export function carouselLayout(width: number, count: number): CarouselLayout {
  const gap = Math.round(Math.max(12, width * GAP_RATIO));
  const edge = Math.round(Math.max(12, width * 0.02));
  const each = (width - 2 * edge - gap * (count - 1)) / count;
  if (count <= 3 && each >= FIT_MIN) return { fit: true, card: Math.floor(Math.min(each, 560)), gap, pad: 0 };
  const card = Math.floor(Math.min(MAX_CARD, Math.max(FIT_MIN, width * 0.6)));
  return { fit: false, card, gap, pad: Math.max(0, Math.floor((width - card) / 2)) };
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The package carousel, with no library: a native scroll-snap track (swipe and momentum on iPad, trackpads) whose cards
 * are scaled and tilted by their distance from the centre (one rAF read of scrollLeft writes CSS variables). Arrows, ←/→
 * and a click on a neighbour glide there with a critically damped spring. With prefers-reduced-motion nothing is
 * transformed and moves are instant. When every card fits, nothing scrolls and the arrows move the raised one.
 */
export function Carousel({ items, label, initial = 0 }: { items: { key: string; name: string; node: ReactNode }[]; label: string; initial?: number }) {
  const count = items.length;
  const viewport = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const anim = useRef<number | null>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(Math.min(initial, count - 1));
  const layout = width > 0 ? carouselLayout(width, count) : null;
  const activeRef = useRef(active);
  const layoutRef = useRef(layout);
  // Handlers read the latest values from refs; written before the effects below run.
  useLayoutEffect(() => {
    activeRef.current = active;
    layoutRef.current = layout;
  });

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Writes each card's distance from the centre (--d, -1..1) and closeness (--p, 0..1) as CSS variables. */
  const paint = useCallback(() => {
    const el = viewport.current;
    const l = layoutRef.current;
    if (!el || !l) return;
    const step = l.card + l.gap;
    const at = l.fit ? activeRef.current : el.scrollLeft / step;
    cards.current.forEach((c, i) => {
      if (!c) return;
      const d = Math.max(-1, Math.min(1, i - at));
      c.style.setProperty('--d', d.toFixed(3));
      c.style.setProperty('--p', (1 - Math.abs(d)).toFixed(3));
    });
    if (!l.fit) {
      const next = Math.max(0, Math.min(count - 1, Math.round(at)));
      if (next !== activeRef.current) setActive(next);
    }
  }, [count]);

  // Back to the raised card after every size change; the scroll position is the user's own otherwise.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !layout) return;
    if (!layout.fit) el.scrollLeft = activeRef.current * (layout.card + layout.gap);
    paint();
  }, [layout?.fit, layout?.card, layout?.gap, paint]); // eslint-disable-line react-hooks/exhaustive-deps
  // Fit mode has no scrolling: the raised card is the state.
  useLayoutEffect(() => paint(), [active, paint]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(paint);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [paint]);

  const stop = useCallback(() => {
    if (anim.current !== null) cancelAnimationFrame(anim.current);
    anim.current = null;
    if (viewport.current) viewport.current.style.scrollSnapType = '';
  }, []);
  // A finger, wheel or key press during a glide takes over.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.addEventListener('pointerdown', stop);
    el.addEventListener('wheel', stop, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', stop);
      el.removeEventListener('wheel', stop);
    };
  }, [stop]);
  useEffect(() => stop, [stop]);

  const goTo = useCallback(
    (index: number) => {
      const el = viewport.current;
      const l = layoutRef.current;
      if (!el || !l) return;
      const i = Math.max(0, Math.min(count - 1, index));
      if (l.fit) {
        setActive(i);
        return;
      }
      const target = i * (l.card + l.gap);
      stop();
      if (reducedMotion()) {
        el.scrollLeft = target;
        return;
      }
      // Snapping would fight the glide: off until it lands, then the track settles on the card by itself.
      el.style.scrollSnapType = 'none';
      let s: SpringState = { x: el.scrollLeft, v: 0 };
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        s = springStep(s, target, dt);
        if (springDone(s, target)) {
          el.scrollLeft = target;
          stop();
          return;
        }
        el.scrollLeft = s.x;
        anim.current = requestAnimationFrame(tick);
      };
      anim.current = requestAnimationFrame(tick);
    },
    [count, stop],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') goTo(activeRef.current + 1);
      else if (e.key === 'ArrowLeft') goTo(activeRef.current - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo]);

  const trackStyle = layout
    ? ({ '--card-w': `${layout.card}px`, '--gap': `${layout.gap}px`, paddingInline: layout.fit ? undefined : layout.pad } as CSSProperties)
    : undefined;

  return (
    <section className={styles.carousel} aria-roledescription="carousel" aria-label={label}>
      <button type="button" className={cx(styles.arrow, styles.arrowPrev)} aria-label="Previous package" disabled={active === 0} onClick={() => goTo(active - 1)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <div ref={viewport} className={cx(styles.viewport, layout?.fit && styles.viewportFit)} style={trackStyle} data-layout={layout ? (layout.fit ? 'fit' : 'scroll') : undefined}>
        {items.map((item, i) => (
          <div
            key={item.key}
            ref={(el) => {
              cards.current[i] = el;
            }}
            className={cx(styles.slot, i === active && styles.slotActive)}
            role="group"
            aria-roledescription="slide"
            aria-label={`${item.name}, ${i + 1} of ${count}`}
            data-active={i === active ? '' : undefined}
            onClick={() => i !== active && goTo(i)}
          >
            {item.node}
          </div>
        ))}
      </div>
      <button type="button" className={cx(styles.arrow, styles.arrowNext)} aria-label="Next package" disabled={active === count - 1} onClick={() => goTo(active + 1)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </button>
      <p className={styles.srOnly} role="status" aria-live="polite">
        {items[active]?.name}, {active + 1} of {count}
      </p>
    </section>
  );
}
