import type { ReactNode } from 'react';

/** Simple line icons for the coach sidebar. Decorative: the link text or aria-label names each item. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const NAV_ICONS = {
  home: (
    <Icon>
      <path d="M4 11 12 4l8 7M6 9.5V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.5" />
    </Icon>
  ),
  clients: (
    <Icon>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
      <path d="M16 4.8a3.3 3.3 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2" />
    </Icon>
  ),
  workouts: (
    <Icon>
      <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
    </Icon>
  ),
  programs: (
    <Icon>
      <rect x="4" y="4" width="16" height="17" rx="3" />
      <path d="M8 2.5v3M16 2.5v3M4 9.5h16M8.5 13.5h7M8.5 17h4" />
    </Icon>
  ),
  exercises: (
    <Icon>
      <path d="M5 4.5h11.5a2.5 2.5 0 0 1 2.5 2.5v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z" />
      <path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H19M9 8.5h6" />
    </Icon>
  ),
  // A calculator: Library > Calculators (body fat, VO2 max).
  calculators: (
    <Icon>
      <rect x="5" y="2.5" width="14" height="19" rx="2.5" />
      <path d="M8.5 6h7v3.5h-7zM8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17.5h.01M12 17.5h.01M15.5 17.5h.01" />
    </Icon>
  ),
  // Columns side by side: Library > Planner (workouts compared while planning).
  planner: (
    <Icon>
      <rect x="3" y="4" width="5" height="16" rx="1.5" />
      <rect x="9.5" y="4" width="5" height="16" rx="1.5" />
      <rect x="16" y="4" width="5" height="16" rx="1.5" />
    </Icon>
  ),
  meals: (
    <Icon>
      <path d="M3.5 12h17a8.5 8.5 0 0 1-17 0Z" />
      <path d="M9 8.5c0-1.5 1-2 1-3.5M13 8.5c0-1.5 1-2 1-3.5" />
    </Icon>
  ),
  activity: (
    <Icon>
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </Icon>
  ),
  // A spark over a baseline: Insights (I1).
  insights: (
    <Icon>
      <path d="M12 3v3M5.6 5.6l2.1 2.1M18.4 5.6l-2.1 2.1M4 17.5h16" />
      <path d="M8 14a4 4 0 1 1 8 0" />
    </Icon>
  ),
  messages: (
    <Icon>
      <path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-8L7 21v-3.5H4A1.5 1.5 0 0 1 2.5 16V7A1.5 1.5 0 0 1 4 5.5Z" />
    </Icon>
  ),
  community: (
    <Icon>
      <circle cx="12" cy="7.5" r="3" />
      <circle cx="5" cy="10" r="2.2" />
      <circle cx="19" cy="10" r="2.2" />
      <path d="M6.5 20c.5-3.4 2.7-5.5 5.5-5.5s5 2.1 5.5 5.5M1.8 18c.3-2 1.5-3.4 3.2-3.6M22.2 18c-.3-2-1.5-3.4-3.2-3.6" />
    </Icon>
  ),
  // A clipboard with a tick: Assessments (AS1).
  assessments: (
    <Icon>
      <rect x="5" y="4.5" width="14" height="17" rx="2.5" />
      <path d="M9 4.5V3.8A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.7M9 4.5h6M9 13.5l2 2 4-4.5" />
    </Icon>
  ),
  plans: (
    <Icon>
      <path d="m12 3 9 5-9 5-9-5 9-5ZM3 12.5l9 5 9-5M3 16.5l9 5 9-5" />
    </Icon>
  ),
  // A person: the rail's Profile item (painter G7; the coach's photo shows on the Profile page).
  profile: (
    <Icon>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
    </Icon>
  ),
  help: (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 2-2.3 3.5M12 17h.01" />
    </Icon>
  ),
  more: (
    <Icon>
      <circle cx="6" cy="6" r="1.6" />
      <circle cx="12" cy="6" r="1.6" />
      <circle cx="18" cy="6" r="1.6" />
      <circle cx="6" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="18" cy="12" r="1.6" />
      <circle cx="6" cy="18" r="1.6" />
      <circle cx="12" cy="18" r="1.6" />
      <circle cx="18" cy="18" r="1.6" />
    </Icon>
  ),
} as const;

export type NavIconName = keyof typeof NAV_ICONS;
