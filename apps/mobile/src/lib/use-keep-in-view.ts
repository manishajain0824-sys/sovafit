import { useCallback, useEffect, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';
import { scrollToShow } from './keep-in-view';

/**
 * Keeps one box of a sheet's ScrollView above the keyboard (the ScrollView is padded by the keyboard's height, so it
 * runs under it). At the largest text a sheet's words push the box under the number pad: this scrolls just enough.
 * Wire `ref` and `onViewLayout` to the ScrollView, `onBoxLayout` to the box (a direct child of the content), `reveal`
 * to the box's onFocus.
 */
export function useKeepInView(keyboard: number, active: boolean) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const box = useRef<{ top: number; bottom: number } | null>(null);

  const reveal = useCallback(() => {
    const b = box.current;
    if (!b || keyboard <= 0) return;
    const y = scrollToShow({ ...b, viewport: viewport.current, keyboard });
    if (y > 0) ref.current?.scrollTo({ y, animated: true });
  }, [keyboard]);

  // The pad comes up with the sheet (the box has autoFocus): scroll once its height is known.
  // Next frame: the ScrollView's keyboard padding has to be laid out first, or the scroll would stop short.
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [active, reveal]);

  const onViewLayout = useCallback((e: LayoutChangeEvent) => {
    viewport.current = e.nativeEvent.layout.height;
  }, []);
  const onBoxLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y, height } = e.nativeEvent.layout;
      box.current = { top: y, bottom: y + height };
      if (active) reveal();
    },
    [active, reveal],
  );

  return { ref, onViewLayout, onBoxLayout, reveal };
}
