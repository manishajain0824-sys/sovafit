import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { logLayoutFor, type LogLayout } from './log-layout-logic';

export type { LogLayout } from './log-layout-logic';

/** The layout for the window on screen now (follows rotation, Split View and Stage Manager resizes). */
export function useLogLayout(): LogLayout {
  const { width, height } = useWindowDimensions();
  return useMemo(() => logLayoutFor(width, height), [width, height]);
}

export { logColumns } from './log-layout-logic';
