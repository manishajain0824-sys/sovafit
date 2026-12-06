import { createContext, createElement, useContext, useMemo, type ReactNode } from 'react';
import { Dimensions, useWindowDimensions } from 'react-native';
import { logLayoutFor, type LogLayout } from './log-layout-logic';

export type { LogLayout } from './log-layout-logic';
export { lastColumnWidth, logColumns, noteCard, type NoteItem } from './log-layout-logic';

const LogLayoutContext = createContext<LogLayout | null>(null);

/**
 * Works the logger's layout out once for the whole screen (follows rotation, Split View and Stage Manager resizes),
 * so the many set rows and boxes read it from context instead of each listening to the window.
 */
export function LogLayoutProvider({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const layout = useMemo(() => logLayoutFor(width, height), [width, height]);
  return createElement(LogLayoutContext.Provider, { value: layout }, children);
}

/** The logger's layout from the screen's LogLayoutProvider (outside one: the window now, without following resizes). */
export function useLogLayout(): LogLayout {
  const layout = useContext(LogLayoutContext);
  if (layout) return layout;
  const { width, height } = Dimensions.get('window');
  return logLayoutFor(width, height);
}

/** A screen that draws with other sizes (logger v2: logger-v2-layout.ts) gives its own layout to everything inside. */
export function LogLayoutOverride({ layout, children }: { layout: LogLayout; children: ReactNode }) {
  return createElement(LogLayoutContext.Provider, { value: layout }, children);
}
