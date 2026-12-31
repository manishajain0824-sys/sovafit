// Back on a screen (from the chat, a photo, another app screen): read again, so a message deleted, hidden or blocked
// since then leaves what is shown (search results, the photos). Not on the first view: the screen reads then anyway.
import { useCallback, useRef } from 'react';
import { useFocusEffect } from './use-focus-effect';

export function useOnReturn(again: () => void): void {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      again();
    }, [again]),
  );
}
