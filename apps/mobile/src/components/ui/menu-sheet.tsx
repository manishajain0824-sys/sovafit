import { Fragment, useRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, sheetFill, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useReduceMotion } from './button';
import { MENU_POPOVER_WIDTH, menuPopoverPlace, type MenuAnchor } from '@/lib/menu-popover-logic';

export type { MenuAnchor } from '@/lib/menu-popover-logic';

export type MenuSheetItem = {
  label: string;
  testID: string;
  onPress: () => void;
  /** Block, Delete, Remove: red text. The action itself asks to confirm. */
  destructive?: boolean;
  /**
   * Can't be used now: greyed at 50%, still focusable, and `detail` says why (UI rules §4.2). Tapping it does nothing.
   */
  disabled?: boolean;
  /** A short second line or a trailing note ("60 → 45 lb", or why it's off). */
  detail?: string;
  /** Drawn before the label (an exercise's number dot). */
  leading?: ReactNode;
};

/** Rows are at least this tall (Patterns board: "full-width rows ≥ 52 pt"). */
export const MENU_ROW_MIN = 52;

/**
 * The one menu for every ⋯ (Patterns board): a rounded sheet from the bottom with full-width rows, destructive rows
 * in red, then a separate Cancel row. Tapping outside or Cancel closes it. The chosen action runs once the sheet has
 * gone, because iOS cannot show another sheet or an alert while one is still closing.
 */
export function MenuSheet({
  title,
  items,
  onClose,
  cancelTestID = 'menu-cancel',
  subtitle,
  anchor = null,
}: {
  /** Null hides the menu; an empty string shows it without a heading. */
  title: string | null;
  /** A line under the heading ("It goes after your round 3 set."). */
  subtitle?: string;
  items: MenuSheetItem[];
  onClose: () => void;
  cancelTestID?: string;
  /** The ⋯ that opened it: on an iPad the menu is a card beside it (phones keep the sheet). */
  anchor?: MenuAnchor | null;
}) {
  const { text, radius } = useTheme();
  const window = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };
  const choose = (action: () => void) => {
    pending.current = action;
    onClose();
    // onDismiss is iOS only.
    if (Platform.OS !== 'ios') runPending();
  };
  const groupRadius = { borderRadius: radius.input + 2 };
  // Rough card height (title, rows, Cancel, padding) to pick below or above the ⋯.
  const cardHeight = (title ? 44 : 0) + items.length * (MENU_ROW_MIN + 2) + MENU_ROW_MIN + space[2] * 3;
  // While it fades out (title null) it stays where it was, not jumping to the bottom.
  const lastAnchor = useRef<MenuAnchor | null>(null);
  if (title !== null) lastAnchor.current = anchor;
  const shownAnchor = title !== null ? anchor : lastAnchor.current;
  const place = shownAnchor ? menuPopoverPlace(shownAnchor, window, cardHeight, space[2]) : null;
  const body = (
    <View style={styles.inner}>
      <View style={[styles.group, groupRadius]}>
        {title ? (
          <View style={styles.title}>
            <Text style={[text('caption'), subtitle ? styles.titleStrong : null]} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? <Text style={text('caption')}>{subtitle}</Text> : null}
          </View>
        ) : null}
        {items.map((item, i) => (
          <Fragment key={item.testID}>
            {i > 0 || title ? <View style={styles.divider} /> : null}
            <Pressable
              testID={item.testID}
              accessibilityRole="button"
              accessibilityState={{ disabled: item.disabled === true }}
              accessibilityHint={item.disabled ? item.detail : undefined}
              onPress={item.disabled ? undefined : () => choose(item.onPress)}
              style={({ pressed }) => [styles.row, pressed && !item.disabled && styles.pressed]}
            >
              <View style={[styles.rowLine, item.disabled && styles.off]}>
                {item.leading}
                <Text style={[text('sectionHeading'), styles.label, item.destructive && styles.destructive]}>{item.label}</Text>
                {item.detail && item.leading ? (
                  <Text style={[text('caption'), styles.trailing]} numberOfLines={2}>
                    {item.detail}
                  </Text>
                ) : null}
              </View>
              {item.detail && !item.leading ? <Text style={[text('caption'), item.disabled && styles.off]}>{item.detail}</Text> : null}
            </Pressable>
          </Fragment>
        ))}
      </View>
      <Pressable
        testID={cancelTestID}
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [styles.group, groupRadius, styles.row, styles.cancel, pressed && styles.pressed]}
      >
        <Text style={[text('sectionHeading'), styles.cancelText]}>Cancel</Text>
      </Pressable>
    </View>
  );
  return (
    <Modal
      visible={title !== null}
      transparent
      animationType={reduceMotion || place ? 'fade' : 'slide'}
      onRequestClose={onClose}
      onDismiss={runPending}
    >
      <Pressable style={place ? StyleSheet.absoluteFill : styles.backdrop} onPress={onClose} accessibilityLabel="Close menu">
        {place ? <View style={[StyleSheet.absoluteFill, styles.scrim]} /> : null}
      </Pressable>
      {place ? (
        <View testID="menu-popover" style={[styles.popover, place, { borderRadius: radius.card }]}>
          {body}
        </View>
      ) : (
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]}>
          {body}
        </SafeAreaView>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: palette.scrim },
  scrim: { backgroundColor: palette.scrim },
  sheet: { backgroundColor: sheetFill },
  popover: { position: 'absolute', width: MENU_POPOVER_WIDTH, backgroundColor: sheetFill, overflow: 'hidden' },
  inner: { padding: space[2], gap: space[2] },
  group: { backgroundColor: palette.card, overflow: 'hidden' },
  title: { paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[2], gap: 2 },
  titleStrong: { fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  label: { flexShrink: 1 },
  trailing: { flex: 1, textAlign: 'right' },
  // Disabled = the same row at 50% (UI rules §4.2), still focusable.
  off: { opacity: 0.5 },
  divider: { height: StyleSheet.hairlineWidth * 2, backgroundColor: palette.border },
  row: { minHeight: MENU_ROW_MIN, justifyContent: 'center', paddingHorizontal: space[4], paddingVertical: space[3] },
  cancel: { alignItems: 'center' },
  cancelText: { fontFamily: fontFamilyFor('sans', 800) },
  destructive: { color: palette.danger },
  pressed: { opacity: pressedOpacity },
});
