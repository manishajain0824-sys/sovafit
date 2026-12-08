// Leaving a screen from one of its own buttons (the workout summary's Done) without tearing down the app on Android.
//
// Why (Android device check, 8 Dec 2026: Done on "Workout done" left a blank white screen, 2 of 2): the button's own
// press re-render (pressed → released) and the navigation that pops the screen used to land in the same UI frame.
// react-native-screens starts the popped screen's exit transition (ViewGroup.startViewTransition on every view in it)
// from a Handler.post that can run before Fabric applies the press re-render. A view removed from a parent that is
// mid-transition stays attached to it (a "disappearing child"), so moving the button's label to another parent then
// throws "addViewAt: … View already has a parent", React Native destroys its host and only a relaunch recovers.
// Navigating once the press has settled and been drawn keeps the two apart. Pure (the scheduler is passed in), so the
// ordering is unit tested; iOS navigates at once, exactly as before.

export type LeaveScheduler = {
  /** Runs once the touch handlers that called `leave` have returned (a fresh task: setTimeout 0). */
  afterPress: (fn: () => void) => void;
  /** Runs on the next frame (requestAnimationFrame). */
  nextFrame: (fn: () => void) => void;
};

/** `leave(go)`, plus `cancel()` to drop a navigation still waiting (the screen went away some other way). */
export type LeaveAfterPress = ((go: () => void) => void) & { cancel: () => void };

/**
 * Returns `leave(go)`: on Android it runs `go` after the press has settled and two frames have passed (the first
 * commits the press re-render, the second has it mounted), and only once however often it is tapped meanwhile (a
 * second `router.back()` would pop the screen under this one too). Elsewhere `go` runs at once, every time.
 * `cancel()` drops a `go` still waiting: the screen calls it when it is left another way first (hardware Back,
 * blur, unmount), so that Back and Done never pop twice. A cancelled leave can be started again.
 */
export function makeLeaveAfterPress(platform: string, scheduler: LeaveScheduler): LeaveAfterPress {
  if (platform !== 'android') return Object.assign((go: () => void) => go(), { cancel: () => undefined });
  let pending: number | null = null;
  let next = 0;
  const leave = (go: () => void) => {
    if (pending !== null) return;
    const ticket = ++next;
    pending = ticket;
    const run = () => {
      if (pending !== ticket) return; // cancelled meanwhile
      go();
    };
    scheduler.afterPress(() => scheduler.nextFrame(() => scheduler.nextFrame(run)));
  };
  return Object.assign(leave, {
    cancel: () => {
      pending = null;
    },
  });
}
