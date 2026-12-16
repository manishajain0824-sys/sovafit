'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export type TabSpec = {
  key: string;
  label: ReactNode;
  /** Its screen exists in Light only: the stylesheet hides this tab in Dark (never a Light phone on a Dark page). */
  lightOnly?: boolean;
};

/**
 * Tabs whose panels are rendered on the server and passed in as children (one per tab, same order). Every panel stays
 * in the page; the open one carries data-on. The stylesheet decides what the others do: hidden behind the open one, or
 * (the assessment steps on a phone) shown one after another with the tab row hidden.
 */
export function TabSet({
  label,
  tabs,
  children,
  className,
  listClassName,
  tabClassName,
  panelsClassName,
  panelClassName,
  stage,
  initial = 0,
}: {
  label: string;
  tabs: TabSpec[];
  children: ReactNode;
  className?: string | undefined;
  listClassName?: string | undefined;
  tabClassName?: string | undefined;
  panelsClassName?: string | undefined;
  panelClassName?: string | undefined;
  /** Drawn inside the panels box, behind the panels (e.g. a photo the panels sit on). */
  stage?: ReactNode;
  /** The tab open first (must not be a lightOnly tab). */
  initial?: number;
}) {
  const [on, setOn] = useState(initial);
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // The raw children, not Children.toArray: that would split each panel's fragment into its parts.
  const panels = Array.isArray(children) ? children : [children];
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') n = (i + tabs.length - 1) % tabs.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    setOn(n);
    refs.current[n]?.focus();
  };
  return (
    <div className={className}>
      <div className={listClassName} role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-t${i}`}
            aria-selected={i === on}
            aria-controls={`${id}-p${i}`}
            tabIndex={i === on ? 0 : -1}
            data-light-only={t.lightOnly ? '' : undefined}
            className={tabClassName}
            onClick={() => setOn(i)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className={panelsClassName}>
        {stage}
        {panels.map((p, i) => (
          <div
            key={tabs[i]?.key ?? i}
            role="tabpanel"
            id={`${id}-p${i}`}
            aria-labelledby={`${id}-t${i}`}
            className={panelClassName}
            data-on={i === on ? '' : undefined}
          >
            {p}
          </div>
        ))}
      </div>
    </div>
  );
}
