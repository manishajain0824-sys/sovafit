import { useCallback, useRef, useState, type RefObject } from 'react';
import { Alert, Linking, type HostInstance } from 'react-native';
import { SAVE_DENIED_TITLE, SAVE_MESSAGES, saveCardToPhotos } from './save-image';
import type { SavedSize } from './save-image-logic';

/**
 * "Save image" for a share card: saving shows a "Saved to Photos" toast ("Saved to Gallery" on Android); a refused permission explains itself and
 * offers Settings (iOS won't ask twice); any other failure says so and offers to try again. Never silent.
 */
export function useSaveCard(card: RefObject<HostInstance | null>, size: SavedSize = 'card') {
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const busy = useRef(false);

  const save = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setToast(null);
    const result = await saveCardToPhotos(card, size);
    busy.current = false;
    setSaving(false);
    if (result === 'saved') {
      setToast(SAVE_MESSAGES.saved);
    } else if (result === 'denied') {
      Alert.alert(SAVE_DENIED_TITLE, SAVE_MESSAGES.denied, [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void Linking.openSettings() },
      ]);
    } else {
      Alert.alert('Couldn’t save the image', 'Something went wrong while saving. Try again.', [
        { text: 'OK', style: 'cancel' },
        { text: 'Try again', onPress: () => void save() },
      ]);
    }
  }, [card, size]);

  return { saving, save, toast, clearToast: useCallback(() => setToast(null), []) };
}

/**
 * "Save image" for a card that is only drawn when asked: the off-screen copy mounts on the first tap (not during the
 * reveal's pop), and the capture waits for its art to load (`onReady`, at most 1.5 s) and two frames to draw it.
 */
export function useSaveOnDemand(size: SavedSize = 'card') {
  const shot = useRef<HostInstance>(null);
  const { saving, save, toast, clearToast } = useSaveCard(shot, size);
  const [mounted, setMounted] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const loaded = useRef<(() => void) | null>(null);
  // A second tap while the copy is being drawn is ignored (useSaveCard ignores one while saving).
  const preparingRef = useRef(false);
  const onReady = useCallback(() => {
    loaded.current?.();
    loaded.current = null;
  }, []);
  const saveNow = useCallback(async () => {
    if (preparingRef.current) return;
    if (!mounted) {
      preparingRef.current = true;
      setPreparing(true);
      const ready = new Promise<void>((resolve) => {
        loaded.current = resolve;
      });
      setMounted(true);
      await Promise.race([ready, new Promise((r) => setTimeout(r, 1500))]);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      preparingRef.current = false;
      setPreparing(false);
    }
    await save();
  }, [mounted, save]);
  return { shot, mounted, onReady, saving: saving || preparing, save: saveNow, toast, clearToast };
}
