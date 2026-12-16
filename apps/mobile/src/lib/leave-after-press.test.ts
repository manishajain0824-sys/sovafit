import { describe, expect, it, vi } from 'vitest';
import { makeLeaveAfterPress, type LeaveScheduler } from './leave-after-press';

/** A scheduler whose queues run only when the test says so, recording what ran in which order. */
function manual() {
  const interactions: (() => void)[] = [];
  const frames: (() => void)[] = [];
  const scheduler: LeaveScheduler = {
    afterPress: (fn) => interactions.push(fn),
    nextFrame: (fn) => frames.push(fn),
  };
  const flushPress = () => interactions.splice(0).forEach((fn) => fn());
  const frame = () => frames.splice(0).forEach((fn) => fn());
  return { scheduler, flushPress, frame };
}

describe('makeLeaveAfterPress', () => {
  it('Android: navigates only after the press has settled and two frames have passed', () => {
    const m = manual();
    const go = vi.fn();
    makeLeaveAfterPress('android', m.scheduler)(go);
    expect(go).not.toHaveBeenCalled(); // never in the press's own frame
    m.frame();
    expect(go).not.toHaveBeenCalled(); // frames queued before the press handler returns don't count
    m.flushPress();
    expect(go).not.toHaveBeenCalled();
    m.frame(); // the press re-render commits
    expect(go).not.toHaveBeenCalled();
    m.frame(); // and is mounted: now it is safe to pop
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('Android: a second tap while leaving does not navigate twice', () => {
    const m = manual();
    const go = vi.fn();
    const leave = makeLeaveAfterPress('android', m.scheduler);
    leave(go);
    leave(go);
    m.flushPress();
    m.frame();
    m.frame();
    leave(go);
    m.flushPress();
    m.frame();
    m.frame();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('iOS: navigates at once, every time (unchanged)', () => {
    const m = manual();
    const go = vi.fn();
    const leave = makeLeaveAfterPress('ios', m.scheduler);
    leave(go);
    leave(go);
    expect(go).toHaveBeenCalledTimes(2);
  });

  it('Android: cancel (hardware Back, blur, unmount) drops a navigation still waiting', () => {
    const m = manual();
    const go = vi.fn();
    const leave = makeLeaveAfterPress('android', m.scheduler);
    leave(go);
    m.flushPress();
    m.frame();
    leave.cancel(); // Back popped the screen between the two frames
    m.frame();
    expect(go).not.toHaveBeenCalled();
  });

  it('Android: after a cancel, a new Done still leaves once (and only the new one runs)', () => {
    const m = manual();
    const first = vi.fn();
    const second = vi.fn();
    const leave = makeLeaveAfterPress('android', m.scheduler);
    leave(first);
    leave.cancel();
    leave(second);
    m.flushPress();
    m.frame();
    m.frame();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('iOS: cancel is a no-op', () => {
    const m = manual();
    const go = vi.fn();
    const leave = makeLeaveAfterPress('ios', m.scheduler);
    leave.cancel();
    leave(go);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
