/** Sent when the coach's own profile (their units) changed outside the page's own forms. */
export const COACH_CHANGED = 'sovafit:coach-changed';

/** True when a shell page took it and reads the coach again itself; otherwise the page needs a server refresh. */
export const shellRefreshedCoach = (): boolean => !window.dispatchEvent(new Event(COACH_CHANGED, { cancelable: true }));
