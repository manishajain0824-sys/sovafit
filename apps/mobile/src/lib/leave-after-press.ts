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

/**
 * Returns `leave(go)`: on Android it runs `go` after the press has settled and two frames have passed (the first
 * commits the press re-render, the second has it mounted), and only once however often it is tapped meanwhile (a
 * second `router.back()` would pop the screen under this one too). Elsewhere `go` runs at once, every time.
 */
export function makeLeaveAfterPress(platform: string, scheduler: LeaveScheduler): (go: () => void) => void {
  if (platform !== 'android') return (go) => go();
  let leaving = false;
  return (go) => {
    if (leaving) return;
    leaving = true;
    scheduler.afterPress(() => scheduler.nextFrame(() => scheduler.nextFrame(go)));
  };
}
