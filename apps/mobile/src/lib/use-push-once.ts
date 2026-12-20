import { useRouter, type Href } from 'expo-router';
import { useCallback, useRef } from 'react';
import { createTapGuard } from './tap-guard';

/**
 * router.push that ignores a second tap within PUSH_ONCE_MS (audit D6): a double tap on a row or tile opens one
 * screen, not two stacked copies. One guard per screen, so two quick taps on different rows also open only one.
 */
export function usePushOnce(): (href: Href) => void {
  const router = useRouter();
  const allow = useRef(createTapGuard()).current;
  return useCallback(
    (href: Href) => {
      if (allow()) router.push(href);
    },
    [router, allow],
  );
}
