/**
 * Where the three round buttons at the top of Today go (TH2, PO 2026-11-23). The chat bubble opens the Coach screen
 * first (not straight into the chat); the bell opens the in-app notifications list (the same as the Community bell);
 * the initials open Profile (the old Settings screen).
 */
export const TODAY_TOP = {
  coach: '/coach',
  notifications: '/community/notifications',
  profile: '/settings',
} as const;

/** The five client tabs, in order (TH2): the Coach tab is gone; Community is a tab. */
export const CLIENT_TABS = ['today', 'workouts', 'community', 'food', 'progress'] as const;
