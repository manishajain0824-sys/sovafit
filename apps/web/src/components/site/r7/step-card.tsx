'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import s from './r7.module.css';

const PHONE = '(max-width: 640px)';
const GROUP = 'data-step-card';

/**
 * One of the five steps. On tablet and desktop it is just its content (the TabSet around it shows one panel at a time,
 * and the summary is hidden). On a phone it is a compact tap-to-open card: number, name and one line, and its text and
 * picture open under it, one card open at a time, the first one open to begin with. It is a native details element that
 * is open in the server HTML, so with JavaScript off every step is open and readable.
 */
export function StepCard({ n, name, say, children }: { n: number; name: string; say: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mq = window.matchMedia(PHONE);
    // Phone: only the first card starts open. Wider: every card stays open (the panels need their content).
    const settle = () => {
      el.open = !mq.matches || n === 1;
    };
    settle();
    const onToggle = () => {
      if (!el.open || !mq.matches) return;
      for (const other of document.querySelectorAll<HTMLDetailsElement>(`details[${GROUP}]`)) {
        if (other !== el) other.open = false;
      }
      // The card that closed above may have pulled this one up under the sticky bar: bring its title back into view.
      requestAnimationFrame(() => {
        const sum = el.querySelector('summary');
        if (sum && sum.getBoundingClientRect().top < 70) sum.scrollIntoView({ block: 'start' });
      });
    };
    el.addEventListener('toggle', onToggle);
    mq.addEventListener('change', settle);
    return () => {
      el.removeEventListener('toggle', onToggle);
      mq.removeEventListener('change', settle);
    };
  }, [n]);

  return (
    <details ref={ref} className={s.stepCard} open {...{ [GROUP]: '' }}>
      <summary className={s.stepSum}>
        <span className={s.stepNum} aria-hidden="true">
          {n}
        </span>
        <span className={s.stepSumText}>
          <b>{name}</b>
          <span>{say}</span>
        </span>
        <span className={s.pm} aria-hidden="true" />
      </summary>
      <div className={s.stepBody}>{children}</div>
    </details>
  );
}
