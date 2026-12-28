import { useIsFocused, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

const CHECK_MS = 50;

/**
 * A key for a screen that a guard shows in place of a closed one (Today after joining a coach). It changes once, when
 * the router has caught up, so the screen opens afresh and its useFocusEffect runs.
 *
 * Since expo-router 58.1.0 a useFocusEffect on such a screen never runs: the router draws the screen while its stored
 * state still names the closed one, and sends its only "focus" event before the screen listens. Today then kept its
 * spinner until another tab was opened. https://github.com/expo/expo/issues/55445; remove this once a release has the
 * fix (https://github.com/expo/expo/pull/55455). A screen opened the normal way keeps key 0 and starts no timer.
 */
export function useOpenAfresh(): number {
  const navigation = useNavigation();
  // What the router draws, and navigation.isFocused() is what it has stored. They differ only in that moment.
  const drawn = useIsFocused();
  const [key, setKey] = useState(0);
  const missed = useRef<boolean | null>(null);
  useEffect(() => {
    missed.current ??= drawn && !navigation.isFocused();
    // Gone to another screen in the meantime: coming back sends the signal.
    if (!drawn) missed.current = false;
    if (!missed.current) return;
    const timer = setInterval(() => {
      if (!navigation.isFocused()) return;
      clearInterval(timer);
      missed.current = false;
      setKey(1);
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [drawn, navigation]);
  return key;
}
