import { Fragment, useRef, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ColorValue } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fontFamilyFor } from '@/theme/fonts';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { menuRowFill, menuSheetFill, palette, pressedOpacity, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useReduceMotion } from './button';
import { MENU_POPOVER_WIDTH, menuPopoverPlace, type MenuAnchor } from '@/lib/menu-popover-logic';

export type { MenuAnchor } from '@/lib/menu-popover-logic';

/** The small icon before a row's label (the mock-up's icon table). Report reasons and Cancel have none. */
export type MenuIconName = 'pencil' | 'bin' | 'minus' | 'flag' | 'block' | 'swap' | 'plus' | 'link' | 'unlink' | 'drop' | 'skip' | 'note' | 'share' | 'camera' | 'image' | 'sides';

const ICON_SIZE = 22;
const ICON_COLUMN = 24;
/** Drawn on a 24 x 24 grid, 2.2 stroke, round caps: the same line icons as the menu mock-up. */
function MenuIcon({ name, color }: { name: MenuIconName; color: ColorValue }) {
  const paths: Record<MenuIconName, ReactNode> = {
    pencil: <><Path d="M4 20h4L19 9l-4-4L4 16v4z" /><Path d="M14 6l4 4" /></>,
    bin: <><Path d="M4 7h16" /><Path d="M10 11v6M14 11v6" /><Path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><Path d="M9 7V4h6v3" /></>,
    minus: <><Circle cx={12} cy={12} r={8.5} /><Path d="M8 12h8" /></>,
    flag: <><Path d="M5 21V4" /><Path d="M5 4h12l-2.5 4.5L17 13H5" /></>,
    block: <><Circle cx={12} cy={12} r={8.5} /><Path d="M6 6l12 12" /></>,
    swap: <><Path d="M7 4 3 8l4 4" /><Path d="M3 8h13a4 4 0 0 1 4 4" /><Path d="m17 20 4-4-4-4" /><Path d="M21 16H8a4 4 0 0 1-4-4" /></>,
    plus: <Path d="M12 5v14M5 12h14" />,
    sides: <><Path d="M8 7l-5 5 5 5" /><Path d="M16 7l5 5-5 5" /><Path d="M3 12h18" /></>,
    link: <><Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
    unlink: <><Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7" /><Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7" /><Path d="M4 4l16 16" /></>,
    drop: <><Path d="M12 4v13" /><Path d="M6 12l6 6 6-6" /><Path d="M5 21h14" /></>,
    skip: <><Path d="M5 5l9 7-9 7z" /><Path d="M18 5v14" /></>,
    note: <><Path d="M5 4h10l4 4v12H5z" /><Path d="M14 4v5h5" /><Path d="M8 13h8M8 17h5" /></>,
    share: <><Path d="M12 15V4" /><Path d="M8 8l4-4 4 4" /><Path d="M6 11H5v9h14v-9h-1" /></>,
    camera: <><Path d="M4 8h3l2-3h6l2 3h3v11H4z" /><Circle cx={12} cy={13} r={3.5} /></>,
    image: <><Rect x={3} y={5} width={18} height={14} rx={2} /><Circle cx={8.5} cy={10} r={1.5} /><Path d="M21 16l-5-5-9 8" /></>,
  };
  return (
    <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      {paths[name]}
    </Svg>
  );
}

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
  /** Drawn before the label (an exercise's number dot); takes the icon's place. */
  leading?: ReactNode;
  /** A small line icon in the label's own colour (so a red row has a red icon and the word). */
  icon?: MenuIconName;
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
      {title ? (
        <View style={styles.title}>
          <Text style={[text('caption'), styles.titleText, subtitle ? styles.titleStrong : null]} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={[text('caption'), styles.titleText]}>{subtitle}</Text> : null}
        </View>
      ) : null}
      <View style={[styles.group, groupRadius]}>
        {items.map((item, i) => {
          const mark = item.leading ?? (item.icon ? <MenuIcon name={item.icon} color={item.destructive ? palette.danger : palette.text} /> : null);
          return (
            <Fragment key={item.testID}>
              {i > 0 ? <View style={[styles.divider, mark || items[i - 1]?.icon || items[i - 1]?.leading ? styles.dividerInset : null]} /> : null}
              <Pressable
                testID={item.testID}
                accessibilityRole="button"
                accessibilityState={{ disabled: item.disabled === true }}
                accessibilityHint={item.disabled ? item.detail : undefined}
                onPress={item.disabled ? undefined : () => choose(item.onPress)}
                style={({ pressed }) => [styles.row, pressed && !item.disabled && styles.pressed]}
              >
                <View style={[styles.rowLine, item.disabled && styles.off]}>
                  {mark ? <View style={styles.markColumn}>{mark}</View> : null}
                  <Text style={[text('sectionHeading'), styles.label, item.destructive && styles.destructive]}>{item.label}</Text>
                  {item.detail && item.leading ? (
                    <Text style={[text('caption'), styles.trailing]} numberOfLines={2}>
                      {item.detail}
                    </Text>
                  ) : null}
                </View>
                {item.detail && !item.leading ? (
                  <Text style={[text('caption'), mark ? styles.detailIndent : null, item.disabled && styles.off]}>{item.detail}</Text>
                ) : null}
              </Pressable>
            </Fragment>
          );
        })}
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
      {/* The dimmer covers the whole screen, behind the sheet, so the sheet's rounded corners sit on it too. */}
      <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} accessibilityLabel="Close menu" />
      {place ? (
        <View testID="menu-popover" style={[styles.popover, place, { borderRadius: radius.card }]}>
          {body}
        </View>
      ) : (
        <View style={styles.bottom} pointerEvents="box-none">
          <SafeAreaView edges={['bottom']} style={[styles.sheet, { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]}>
            {body}
          </SafeAreaView>
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: palette.scrim },
  // A hairline along the top so the sheet has an edge on the dimmed page in Dark.
  sheet: { backgroundColor: menuSheetFill, borderTopWidth: StyleSheet.hairlineWidth * 2, borderColor: palette.border },
  popover: { position: 'absolute', width: MENU_POPOVER_WIDTH, backgroundColor: menuSheetFill, overflow: 'hidden' },
  inner: { padding: space[2], gap: space[2] },
  group: { backgroundColor: menuRowFill, overflow: 'hidden' },
  // The heading sits on the sheet above the first row card, not inside it.
  title: { paddingHorizontal: space[3], paddingTop: space[2], paddingBottom: 0, gap: 2 },
  // Full-strength text: the grey caption colour is only 4.0 : 1 on the Light sheet.
  titleText: { color: palette.text },
  titleStrong: { fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  markColumn: { width: ICON_COLUMN, alignItems: 'center', justifyContent: 'center' },
  detailIndent: { marginLeft: ICON_COLUMN + space[3] },
  // Hairlines start after the icon column.
  dividerInset: { marginLeft: space[4] + ICON_COLUMN + space[3] },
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
