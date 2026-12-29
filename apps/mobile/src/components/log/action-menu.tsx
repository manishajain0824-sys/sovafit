import type { ReactNode } from 'react';
import { MenuSheet, type MenuIconName } from '@/components/ui/menu-sheet';

export type MenuItem = {
  title: string;
  testID: string;
  onPress: () => void;
  destructive?: boolean;
  /** Greyed and inert, `detail` saying why (still focusable). */
  disabled?: boolean;
  detail?: string;
  leading?: ReactNode;
};

/** Which icon a logger or summary row gets, from its stable test id (superset rows with a numbered dot keep the dot). */
export function menuIconFor(testID: string): MenuIconName | undefined {
  if (testID === 'menu-swap') return 'swap';
  if (testID === 'menu-add-exercise' || testID === 'menu-add-after-superset') return 'plus';
  if (testID === 'menu-superset-next' || testID === 'menu-superset-new') return 'link';
  if (testID === 'menu-per-side') return 'sides';
  if (testID === 'menu-split-superset') return 'unlink';
  if (testID === 'menu-remove-exercise') return 'minus';
  if (testID === 'menu-row-add-drop' || testID.startsWith('menu-line-drop-') || testID === 'menu-drop-all') return 'drop';
  if (testID === 'menu-delete-set' || testID.startsWith('menu-line-delete-')) return 'bin';
  if (testID === 'menu-line-note') return 'note';
  if (testID.startsWith('summary-share-')) return 'share';
  if (testID === 'summary-save-as-image') return 'image';
  return undefined;
}

/** The old rows typed a "+" into the label; the plus icon replaces it. */
export const menuLabel = (title: string): string => title.replace(/^\+\s+/, '');

/** The logger's and the summary's ⋯ menus: the app's one menu sheet (see MenuSheet). */
export function ActionMenu({
  title,
  subtitle,
  items,
  onClose,
}: {
  /** Null hides the menu. */
  title: string | null;
  subtitle?: string;
  items: MenuItem[];
  onClose: () => void;
}) {
  return (
    <MenuSheet
      title={title}
      subtitle={subtitle}
      items={items.map((i) => ({ icon: menuIconFor(i.testID), label: menuLabel(i.title), testID: i.testID, onPress: i.onPress, destructive: i.destructive, disabled: i.disabled, detail: i.detail, leading: i.leading }))}
      onClose={onClose}
    />
  );
}
