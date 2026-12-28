// 28 Dec 2026: after "Check again" > "Join", Today stayed on its spinner until another tab was opened. Since 58.1.0
// expo-router's own useFocusEffect never runs on a screen that a guard shows in place of a closed one
// (github.com/expo/expo/issues/55445): the router draws the new screen before its stored state knows it, says "not in
// view" when the screen opens, and sends no "focus" event afterwards.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));

const nav = vi.hoisted(() => {
  const listeners = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const state = { drawn: true, stored: true };
  return {
    listeners,
    state,
    // The router's hook has its navigation only on its second pass: `load()` is that pass.
    load: (): void => undefined,
    navigation: {
      isFocused: () => state.stored,
      addListener: (type: 'focus' | 'blur', cb: () => void) => {
        listeners[type].add(cb);
        return () => void listeners[type].delete(cb);
      },
    },
  };
});

// expo-router 58.1.1's useFocusEffect, in short (build/useFocusEffect.js). Like the real one it does nothing on its
// first pass: its `optionalNavigation` is null until an effect has loaded it, and the hook runs again with it.
vi.mock('expo-router', async () => {
  const { hooks } = await import('./fake-hooks');
  return {
    useNavigation: () => nav.navigation,
    useIsFocused: () => nav.state.drawn,
    useFocusEffect: (effect: () => (() => void) | void) => {
      const [loaded, setLoaded] = hooks.useState(false);
      nav.load = () => setLoaded(true);
      hooks.useEffect(() => {
        if (!loaded) return;
        let on = false;
        let cleanup: (() => void) | void;
        const start = () => {
          if (on) return;
          cleanup = effect();
          on = true;
        };
        const stop = () => {
          cleanup?.();
          cleanup = undefined;
          on = false;
        };
        if (nav.navigation.isFocused()) start();
        const offFocus = nav.navigation.addListener('focus', start);
        const offBlur = nav.navigation.addListener('blur', stop);
        return () => {
          cleanup?.();
          offFocus();
          offBlur();
        };
      }, [effect, loaded]);
    },
  };
});

import { mount as mountOnly, unmount } from './fake-hooks';
import { useFocusEffect } from './use-focus-effect';

/** Opens a screen: the first pass, then the router's second one (with its navigation). */
const mount = (fn: () => unknown) => {
  const view = mountOnly(fn);
  nav.load();
  return view;
};

const started = vi.fn();
const stopped = vi.fn();
const plain = () => {
  started();
  return () => void stopped();
};
const screen = () => {
  let effect = () => {
    started();
    return () => void stopped();
  };
  const view = mount(() => useFocusEffect(effect));
  return {
    ...view,
    changeEffect: () => {
      const before = effect;
      effect = () => before();
      view.rerender();
    },
  };
};
const send = (type: 'focus' | 'blur') => {
  nav.state.drawn = nav.state.stored = type === 'focus';
  [...nav.listeners[type]].forEach((cb) => cb());
};

beforeEach(() => {
  nav.state.drawn = true;
  nav.state.stored = true;
  started.mockClear();
  stopped.mockClear();
});
afterEach(() => unmount());

describe('useFocusEffect', () => {
  it('runs on the screen a guard shows, though the router says "not in view" and sends no event', () => {
    nav.state.stored = false;
    const s = screen();
    expect(started).toHaveBeenCalledTimes(1);
    // The router catches up without a word: nothing runs twice.
    nav.state.stored = true;
    s.rerender();
    expect(started).toHaveBeenCalledTimes(1);
    expect(stopped).not.toHaveBeenCalled();
  });

  it('stops when that screen goes out of view, and runs again when it comes back', () => {
    nav.state.stored = false;
    const s = screen();
    send('blur');
    s.rerender();
    expect(stopped).toHaveBeenCalledTimes(1);
    send('focus');
    s.rerender();
    expect(started).toHaveBeenCalledTimes(2);
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('does not run twice when the router has caught up by its own second pass', () => {
    nav.state.stored = false;
    mountOnly(() => useFocusEffect(plain));
    expect(started).toHaveBeenCalledTimes(1);
    nav.state.stored = true;
    nav.load();
    expect(started).toHaveBeenCalledTimes(1);
    send('blur');
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('on a screen opened the normal way it is the router that starts it, on its second pass', () => {
    mountOnly(() => useFocusEffect(plain));
    expect(started).not.toHaveBeenCalled();
    nav.load();
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('does not run twice when the "focus" event does come late', () => {
    nav.state.stored = false;
    screen();
    send('focus');
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('runs again with a changed effect, before and after the router caught up', () => {
    nav.state.stored = false;
    const s = screen();
    s.changeEffect();
    expect([started.mock.calls.length, stopped.mock.calls.length]).toEqual([2, 1]);
    nav.state.stored = true;
    s.changeEffect();
    expect([started.mock.calls.length, stopped.mock.calls.length]).toEqual([3, 2]);
  });

  it('on a screen opened the normal way runs once, stops once on leaving, and runs once on coming back', () => {
    const s = screen();
    expect(started).toHaveBeenCalledTimes(1);
    send('blur');
    s.rerender();
    expect(stopped).toHaveBeenCalledTimes(1);
    send('focus');
    s.rerender();
    expect(started).toHaveBeenCalledTimes(2);
    unmount();
    expect(stopped).toHaveBeenCalledTimes(2);
  });

  it('does not run on a screen that is not in view', () => {
    nav.state.drawn = nav.state.stored = false;
    screen();
    expect(started).not.toHaveBeenCalled();
  });

  it('cleans up once when the guard\'s screen is closed, and once when the late "focus" was heard first', () => {
    nav.state.stored = false;
    screen();
    unmount();
    expect(stopped).toHaveBeenCalledTimes(1);
    screen();
    send('focus');
    send('blur');
    unmount();
    expect([started.mock.calls.length, stopped.mock.calls.length]).toEqual([2, 2]);
  });

  it('takes an effect with no clean-up, as the router\'s does', () => {
    nav.state.stored = false;
    const ran = vi.fn();
    const effect = () => void ran();
    const view = mount(() => useFocusEffect(effect));
    send('blur');
    view.rerender();
    send('focus');
    view.rerender();
    expect(ran).toHaveBeenCalledTimes(2);
  });

  it('where the router works it adds nothing: no listener of its own, no second start', () => {
    const s = screen();
    expect(nav.listeners.blur.size).toBe(1); // the router's own
    s.rerender();
    s.changeEffect();
    expect(nav.listeners.blur.size).toBe(1);
    expect([started.mock.calls.length, stopped.mock.calls.length]).toEqual([2, 1]);
  });

  it('only a screen that OPENS unseen is started here: an open screen behaves as with the router alone', () => {
    const s = screen();
    // The router has stored the next screen but not drawn it yet, and the effect changes in that moment: the router's
    // hook stops the old one and does not start the new one. Neither do we.
    nav.state.stored = false;
    s.changeEffect();
    expect([started.mock.calls.length, stopped.mock.calls.length]).toEqual([1, 1]);
    expect(nav.listeners.blur.size).toBe(1);
  });
});

describe('every screen uses it', () => {
  const src = join(__dirname, '..');
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  const read = (f: string) => readFileSync(join(src, f), 'utf8');
  // One import statement at a time, over several lines too.
  const routerImports = (s: string) => (s.match(/import\s[^;]*?from 'expo-router[^']*'/g) ?? []).join('\n');

  it("never the router's own", () => {
    const own = files.filter((f) => /\buseFocusEffect\b/.test(routerImports(read(f))));
    expect(own).toEqual(['lib/use-focus-effect.ts']);
    // Nor react-navigation's, which the router's is built on.
    expect(files.filter((f) => /import\s[^;]*?\buseFocusEffect\b[^;]*?from '@react-navigation/.test(read(f)))).toEqual([]);
    // (expo-router/react-navigation is covered by routerImports above: it matches every 'expo-router…' path.)
  });

  it('Today no longer opens afresh as well: with both, it would load twice after joining a coach', () => {
    expect(files.filter((f) => /use-open-afresh|useOpenAfresh/.test(read(f)))).toEqual([]);
  });

  it('the lint rule that stops a new one is in place, for the phone app only', () => {
    const lint = readFileSync(join(src, '..', '..', '..', 'eslint.config.mjs'), 'utf8');
    for (const from of ['expo-router', 'expo-router/react-navigation', '@react-navigation/native']) {
      expect(lint).toContain(`{ name: '${from}', importNames: ['useFocusEffect'], message: focusHookMessage }`);
    }
    expect(lint).toContain("ignores: ['apps/mobile/src/lib/use-focus-effect.ts'");
  });

  it('a screen a guard opens never answers with <Redirect>, which waits for the router\'s own', () => {
    for (const f of ['app/(app)/home.tsx', 'app/(app)/(tabs)/today.tsx', 'app/(auth)/_layout.tsx', 'app/(auth)/sign-in.tsx']) {
      expect(read(f), f).not.toMatch(/<Redirect/);
    }
  });
});
