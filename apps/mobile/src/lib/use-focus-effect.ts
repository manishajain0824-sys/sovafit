import { useFocusEffect as useRouterFocusEffect, useIsFocused, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef } from 'react';

type FocusEffect = Parameters<typeof useRouterFocusEffect>[0];

/**
 * The router's useFocusEffect for every screen and hook of the app: runs `effect` while the screen is in view and its
 * clean-up when the screen leaves, closes or `effect` changes. Wrap `effect` in useCallback, as for the router's own.
 *
 * It is the router's own hook plus one case. Since expo-router 58.1.0 the router's hook never runs on a screen that a
 * guard shows in place of a closed one (Today after joining a coach): the router draws the screen while its stored
 * state still names the closed one, says "not in view" when the screen opens, and sends its only "focus" event before
 * the screen listens (https://github.com/expo/expo/issues/55445). Only a screen that OPENS in that state is started
 * here; everywhere else the router's hook alone starts and stops the effect, exactly as before.
 *
 * To remove once a release has the fix (https://github.com/expo/expo/pull/55455): delete this file and its test, the
 * `routerFocusHook` rule in eslint.config.mjs, and import useFocusEffect from 'expo-router' again.
 */
export function useFocusEffect(effect: FocusEffect): void {
  const navigation = useNavigation();
  // What the router draws; navigation.isFocused() is what it has stored. They differ only in that moment.
  const drawn = useIsFocused();
  // One running copy of the effect, whoever starts it: the late "focus" event cannot start it a second time.
  const run = useMemo(() => {
    let on = false;
    let cleanup: ReturnType<FocusEffect>;
    return {
      start: () => {
        if (on) return;
        on = true;
        cleanup = effect();
      },
      stop: () => {
        if (!on) return;
        on = false;
        const end = cleanup;
        cleanup = undefined;
        if (typeof end === 'function') end();
      },
    };
  }, [effect]);

  // The missed case, judged once, when the screen opens. Before the router's hook, so that a changed effect is
  // stopped here before the router starts the new one.
  const missed = useRef<boolean | null>(null);
  useEffect(() => {
    missed.current ??= drawn && !navigation.isFocused();
    // Left the screen, or the router has caught up: from here on its own hook hears everything.
    if (!drawn || navigation.isFocused()) missed.current = false;
    if (!missed.current) return;
    run.start();
    const off = navigation.addListener('blur', run.stop);
    return () => {
      off();
      run.stop();
    };
  }, [run, drawn, navigation]);

  useRouterFocusEffect(
    useCallback(() => {
      run.start();
      return run.stop;
    }, [run]),
  );
}
