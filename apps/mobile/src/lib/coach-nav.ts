// Pure navigation rules for the coach chat and the Coach screen (build 13, unit tested).
//
// The coach area is one stack with the chat at its root and the Coach screen (profile, goal, Recipes from <coach>) pushed
// on top of it from the chat header: Today -> chat -> Coach screen -> Recipes from <coach>. Back from the Coach screen
// lands on the chat, Back from the chat on Today (or wherever the chat was opened from). Nothing ever pushes a second
// chat: from inside the coach area the existing chat is returned to (dismissTo), so there is no chat -> profile -> chat
// loop.

/** The chat with the coach: the root of the coach stack. */
export const COACH_CHAT_HREF = '/coach/chat';
/** The Coach screen (the coach's profile), pushed on top of the chat. */
export const COACH_PROFILE_HREF = '/coach';

/** Screens that sit above the chat in the coach stack (the Coach screen and Recipes from <coach>, which it opens). */
const ABOVE_CHAT = /^\/coach(-meals)?(\/|$)/;

/** A navigation state as React Navigation keeps it (only what is read here). */
export type NavState = { routes: ReadonlyArray<{ name: string; state?: NavState }> } | undefined;

/** True when the coach chat is somewhere in the open stacks (the coach group with its chat route). */
export function chatInStack(state: NavState): boolean {
  if (!state) return false;
  return state.routes.some((r) => (r.name === 'coach' && (!r.state || r.state.routes.some((c) => c.name === 'chat'))) || chatInStack(r.state));
}

/**
 * How to show the chat from the current screen: nothing when it is already open; back down to the existing chat
 * (dismissTo) from a screen above it in the coach stack; push a chat when the screen is Recipes from <coach> opened
 * from the Food tab (no chat under it); otherwise open it as the coach stack's root (navigate).
 */
export function openChatFrom(currentPath: string, hasChat = true): 'navigate' | 'dismissTo' | 'push' | null {
  if (currentPath === COACH_CHAT_HREF) return null;
  if (!ABOVE_CHAT.test(currentPath)) return 'navigate';
  return hasChat ? 'dismissTo' : 'push';
}

/** The chat header's hint for the tappable coach photo and name. */
export function coachProfileHint(firstName: string | null): string {
  return firstName ? `Opens ${firstName}’s profile` : 'Opens your coach’s profile';
}

/** Chat info (drawing 2026-12-30): Search, Media and the Coach screen, pushed from the chat header. */
export const COACH_INFO_HREF = '/coach/info';
export const COACH_SEARCH_HREF = '/coach/search';
export const COACH_MEDIA_HREF = '/coach/media';

/** The chat header's hint for the tappable coach photo and name, which open Chat info. */
export function chatInfoHint(firstName: string | null): string {
  return `Opens chat info: search, photos and ${firstName ? `${firstName}’s` : 'your coach’s'} profile`;
}
