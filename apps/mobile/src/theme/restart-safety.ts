import { reloadApp } from '../lib/reload-app';

// Android's AUTOMATIC theme restarts (the phone switching Light/Dark with Match my phone, the dark refresh turning on)
// restart the app's code (android-theme.ts says why). Anything typed and not yet saved lives only in the screens, so an
// automatic restart waits for a moment where nothing can be lost: a tab's own screen (Today, Workouts, Community, Food,
// You) with no sheet or dialog open and no workout stored on the phone. Until then it is held and tried again each time
// the app comes back to the front (or at the next start, which applies it anyway). The Settings → Appearance change is
// not automatic: the person is on Settings and asked for it, so it restarts at once (use-appearance.ts).

/** A tab's own screen: the only places an automatic restart may happen. */
export const TAB_ROOTS: ReadonlySet<string> = new Set(['/today', '/workouts', '/community', '/food', '/progress']);

export type RestartState = { pathname: string | null; openModals: number; workoutStored: boolean };

/** Whether an automatic restart can't lose anything now. */
export function restartIsSafe({ pathname, openModals, workoutStored }: RestartState): boolean {
  return pathname !== null && TAB_ROOTS.has(pathname) && openModals === 0 && !workoutStored;
}

const state: RestartState = { pathname: null, openModals: 0, workoutStored: false };
let pending = false;

export function setRestartPathname(pathname: string | null): void {
  state.pathname = pathname;
}
export function setRestartWorkoutStored(stored: boolean): void {
  state.workoutStored = stored;
}
export function modalOpened(): void {
  state.openModals += 1;
}
export function modalClosed(): void {
  state.openModals = Math.max(0, state.openModals - 1);
}

/** Whether a restart is being held for a safe moment. */
export function restartPending(): boolean {
  return pending;
}

/**
 * Asks for an automatic restart: now when safe (true), else held (false) and tried again by retryPendingRestart.
 * `reload` is for tests.
 */
export function requestAutoRestart(reload: () => Promise<boolean> = reloadApp, now: RestartState = state): boolean {
  if (!restartIsSafe(now)) {
    pending = true;
    return false;
  }
  pending = false;
  void reload();
  return true;
}

/** The app came back to the front: a held restart goes ahead if it is safe now. */
export function retryPendingRestart(reload: () => Promise<boolean> = reloadApp, now: RestartState = state): boolean {
  return pending ? requestAutoRestart(reload, now) : false;
}
