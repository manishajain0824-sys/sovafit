'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The features page's sticky "On this page" bar. The chip of the section being read is marked (aria-current) and, on
 * a phone where the chips scroll sideways, kept in view.
 */
export function JumpBar({
  items,
  className,
  innerClassName,
}: {
  items: { id: string; nav: string }[];
  className?: string | undefined;
  innerClassName?: string | undefined;
}) {
  const [on, setOn] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sections = items.map((i) => document.getElementById(i.id)).filter((el): el is HTMLElement => el !== null);
    const pick = () => {
      // The last section whose top has passed the line under the sticky bars.
      const line = 160;
      let current: string | null = null;
      for (const el of sections) if (el.getBoundingClientRect().top <= line) current = el.id;
      setOn(current);
    };
    const first = requestAnimationFrame(pick);
    window.addEventListener('scroll', pick, { passive: true });
    window.addEventListener('resize', pick);
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener('scroll', pick);
      window.removeEventListener('resize', pick);
    };
  }, [items]);

  useEffect(() => {
    const chip = on ? row.current?.querySelector<HTMLElement>(`a[href="#${on}"]`) : null;
    const box = row.current;
    if (!chip || !box || box.scrollWidth <= box.clientWidth) return;
    box.scrollTo({ left: chip.offsetLeft - 16, behavior: 'smooth' });
  }, [on]);

  return (
    <nav className={className} aria-label="On this page">
      <div className={innerClassName} ref={row}>
        {items.map((j) => (
          <a key={j.id} href={`#${j.id}`} aria-current={on === j.id ? 'true' : undefined}>
            {j.nav}
          </a>
        ))}
      </div>
    </nav>
  );
}
