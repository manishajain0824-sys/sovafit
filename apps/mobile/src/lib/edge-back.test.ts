import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { claimsEdgeBack, edgeBackHandlers, isButtonNavigation, sendsBack } from './edge-back';

/** A finger that started at x = `start` and has moved dx, dy. */
const g = (start: number, dx: number, dy = 0, vx = 0, touches = 1) => ({ moveX: start + dx, dx, dy, vx, numberActiveTouches: touches });

describe('which phones get the edge swipe', () => {
  it('is the tall navigation bar of Back / Home / Recents buttons, not the slim gesture handle', () => {
    expect(isButtonNavigation(48)).toBe(true);
    expect(isButtonNavigation(24)).toBe(false);
    expect(isButtonNavigation(32)).toBe(false);
    expect(isButtonNavigation(0)).toBe(false);
  });
});

describe('claiming the finger', () => {
  it('takes a rightward drag that starts at the left edge', () => {
    expect(claimsEdgeBack(g(8, 20, 4))).toBe(true);
  });
  it('leaves every other drag to the screen', () => {
    expect(claimsEdgeBack(g(60, 40))).toBe(false); // not from the edge (the logger's page swipe, swipe to reply)
    expect(claimsEdgeBack(g(8, -30))).toBe(false); // leftward
    expect(claimsEdgeBack(g(8, 20, 15))).toBe(false); // mostly a scroll
    expect(claimsEdgeBack(g(8, 6))).toBe(false); // still a tap
    expect(claimsEdgeBack(g(8, 30, 0, 0, 2))).toBe(false); // two fingers
  });
});

describe('letting go', () => {
  it('goes back after a long pull or a flick, not a short or dragged-back one', () => {
    expect(sendsBack(g(8, 90))).toBe(true);
    expect(sendsBack(g(8, 40, 0, 0.8))).toBe(true);
    expect(sendsBack(g(8, 40, 0, 0.1))).toBe(false);
    expect(sendsBack(g(8, 20, 0, 0.8))).toBe(false);
    expect(sendsBack(g(8, 90, 120))).toBe(false);
  });
});

describe('the handlers', () => {
  const make = (over: { inset?: number; canGoBack?: boolean; sheetOpen?: boolean } = {}) => {
    const back = vi.fn();
    const handlers = edgeBackHandlers({ bottomInset: () => over.inset ?? 48, canGoBack: () => over.canGoBack ?? true, sheetOpen: () => over.sheetOpen ?? false, back });
    return { back, handlers };
  };

  it('presses back once, only on release', () => {
    const { back, handlers } = make();
    expect(handlers.onMoveShouldSetPanResponder(null, g(8, 20))).toBe(true);
    expect(back).not.toHaveBeenCalled();
    handlers.onPanResponderRelease(null, g(8, 120));
    expect(back).toHaveBeenCalledTimes(1);
  });
  it('does nothing with gesture navigation, so the system back is the only one', () => {
    expect(make({ inset: 24 }).handlers.onMoveShouldSetPanResponder(null, g(8, 20))).toBe(false);
  });
  it('does nothing where there is nowhere to go back to (back there would close the app)', () => {
    expect(make({ canGoBack: false }).handlers.onMoveShouldSetPanResponder(null, g(8, 20))).toBe(false);
  });
  it('leaves a sheet or dialog alone: the screen under it must not be popped', () => {
    const { back, handlers } = make({ sheetOpen: true });
    expect(handlers.onMoveShouldSetPanResponder(null, g(8, 20))).toBe(false);
    expect(back).not.toHaveBeenCalled();
  });
  it('never goes first and never holds off a native scroll, so sideways swipes on screen still win', () => {
    const { handlers } = make();
    expect(handlers).not.toHaveProperty('onMoveShouldSetPanResponderCapture');
    expect(handlers).not.toHaveProperty('onStartShouldSetPanResponder');
    expect(handlers.onShouldBlockNativeResponder()).toBe(false);
    expect(handlers.onPanResponderTerminationRequest()).toBe(true);
  });
});

describe('wiring', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  it('wraps the whole app', () => {
    expect(read('../app/_layout.tsx')).toMatch(/<EdgeBack>\s*<RootStack \/>\s*<\/EdgeBack>/);
  });
  it('asks about every sheet, and the one page that is not counted as one covers itself', () => {
    expect(read('../components/edge-back.tsx')).toContain('sheetOpen: openSheets.any');
    expect(read('../components/consent/agreement-cover.tsx')).toContain('useEffect(() => openSheets.cover(), []);');
  });
  it('is Android only and goes through the back button itself, so screens that block back still do', () => {
    const view = read('../components/edge-back.tsx');
    expect(view).toContain("if (Platform.OS !== 'android') return children;");
    expect(view).toContain("DeviceEventEmitter.emit('hardwareBackPress')");
  });
  it('is not taken from a sideways swipe already under way on screen: those refuse to hand it over', () => {
    // A finger a child already holds is still offered to every view above it, so the child has to say no.
    for (const path of ['../components/food/day-strip.tsx', '../components/ui/use-swipe-dismiss.ts', '../components/messages/swipe-to-reply.tsx', '../components/log/set-table.tsx', '../components/log-v2/logger-v2-pages.tsx']) {
      expect(read(path), path).toContain('onPanResponderTerminationRequest: () => false');
    }
  });
});
