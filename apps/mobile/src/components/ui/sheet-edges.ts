import type { Edge } from 'react-native-safe-area-context';

/**
 * Safe-area edges for a logging sheet (presentation: 'modal') that frames itself. On iPhone it is a page sheet, already
 * under the status bar; on Android it is the full screen, so it must keep its title and close button out from under it.
 */
export function sheetEdges(os: string): Edge[] {
  return os === 'android' ? ['top', 'left', 'right', 'bottom'] : ['left', 'right', 'bottom'];
}
