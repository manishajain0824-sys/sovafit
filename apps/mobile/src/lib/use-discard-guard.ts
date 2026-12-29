import { useNavigation, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { discardGuards } from './discard-guards';

/**
 * "Discard changes?" for a sheet or page with typing in it (Patterns board). While `dirty`, every way out asks first:
 * the × (which just goes back), iOS swipe-down on a sheet, swipe-back and Android Back. With nothing typed it closes at
 * once. After a save, leave through `leave(go)`, which skips the question. While `busy` (a save is running) nothing
 * closes the page and nothing is asked: the save closes it, or says what went wrong. It also stops asking when the app
 * itself has to close the page (discard-guards.ts), but never while busy.
 */
export function useDiscardGuard(dirty: boolean, busy = false): { leave: (go: () => void) => void } {
  const navigation = useNavigation();
  const [released, setReleased] = useState(false);
  const after = useRef<(() => void) | null>(null);
  const [letGo, setLetGo] = useState(0);
  const gone = useRef<(() => void) | null>(null);
  const saving = useRef(busy);
  saving.current = busy;
  // Read when `leave` runs, not when it was made: a save starts before `busy` is set and leaves after.
  const held = useRef(false);
  held.current = (dirty || busy) && !released && letGo === 0;
  const typedNow = useRef(false);
  typedNow.current = dirty && !busy;

  usePreventRemove(held.current, ({ data }) => {
    if (busy) return;
    Alert.alert('Discard changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          after.current = () => navigation.dispatch(data.action);
          setReleased(true);
        },
      },
    ]);
  });

  // The guard is off once React has re-rendered without it; only then can the screen go.
  useEffect(() => {
    if (!released || !after.current) return;
    const go = after.current;
    after.current = null;
    go();
  }, [released]);

  useEffect(
    () =>
      discardGuards.add((done) => {
        // Never while a save runs: the page stays held, and asks as before if the save fails. The trip goes on anyway
        // after LET_GO_MS.
        if (done && saving.current) return;
        gone.current = done;
        setLetGo((n) => (done ? n + 1 : 0));
      }),
    [],
  );
  useEffect(() => {
    if (letGo > 0) gone.current?.();
  }, [letGo]);

  const leave = useCallback((go: () => void) => {
    // Nothing was typed when this save started and something is now: going asks, so the new words aren't lost.
    if (!held.current || (!dirty && typedNow.current)) {
      go();
      return;
    }
    after.current = go;
    setReleased(true);
  }, [dirty]);
  return { leave };
}

/**
 * The same question for a React Native Modal sheet (which can't hold back its own swipe-down: give it
 * `allowSwipeDismissal={!dirty}`, so with typing in it only the ×, which asks, closes it).
 */
export function closeAsking(dirty: boolean, close: () => void): void {
  if (!dirty) {
    close();
    return;
  }
  Alert.alert('Discard changes?', undefined, [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: close },
  ]);
}
