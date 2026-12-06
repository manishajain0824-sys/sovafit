import { useSyncExternalStore } from 'react';

const noSubscribe = () => () => undefined;

/**
 * False in the server render and while React takes the page over, true after (and straight away in anything mounted
 * later). For controls that must do nothing until the page's script runs, such as a form whose plain browser submit
 * would skip its handler.
 */
export const useHydrated = () => useSyncExternalStore(noSubscribe, () => true, () => false);
