import type { ReactNode } from 'react';
import { MenuSheet } from '@/components/ui/menu-sheet';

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
      items={items.map((i) => ({ label: i.title, testID: i.testID, onPress: i.onPress, destructive: i.destructive, disabled: i.disabled, detail: i.detail, leading: i.leading }))}
      onClose={onClose}
    />
  );
}
