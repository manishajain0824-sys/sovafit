import type { ReactNode } from 'react';

/** Line icons for the Calculators list, in the sidebar's style (24 grid, 2 px stroke). Decorative. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const CALCULATOR_ICONS = {
  // A percent sign in a ring: body fat %.
  bodyFat: (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 15.5l7-7" />
      <circle cx="9" cy="9" r="1.2" />
      <circle cx="15" cy="15" r="1.2" />
    </Icon>
  ),
  // A heart with a pulse line: VO2 max (heart rate after the walk).
  vo2: (
    <Icon>
      <path d="M12 20s-7-4.4-8.6-9A4.6 4.6 0 0 1 12 6.6 4.6 4.6 0 0 1 20.6 11c-1.6 4.6-8.6 9-8.6 9Z" />
      <path d="M6.5 12.5h3l1.5-2.5 2 4.5 1.5-2h3" />
    </Icon>
  ),
  // A plate with a fork: macros (calories, protein, carbs, fat).
  macros: (
    <Icon>
      <circle cx="13" cy="12" r="7" />
      <circle cx="13" cy="12" r="3.5" />
      <path d="M3 4v6M3 10v10M1.5 4v3.5a1.5 1.5 0 0 0 3 0V4" />
    </Icon>
  ),
} as const;

export type CalculatorIcon = keyof typeof CALCULATOR_ICONS;
