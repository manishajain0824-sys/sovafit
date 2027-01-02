import { Fragment, type ReactNode, type Ref } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { REACTIONS, type PhoneMenuItem, type ReactionKey } from '@caltracker/shared';
import { MenuIcon, type MenuIconName } from '@/components/ui/menu-sheet';
import { ListDim } from './hold-list';
import { holdProgress, useHeldMotion } from './hold-motion';
import { floatingTrayStyle } from '@/components/ui/painter-community';
import { reactionPillStyle } from '@/components/ui/painter-coach';
import { sheetDivider, sheetIconColor, sheetLabel } from '@/components/ui/painter-sheet';
import { bubbleItemLabel } from '@/lib/reaction-bubble-logic';
import { palette, pressedOpacity, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// Press and hold on a chat message (chat actions PR 9, pictures hold-1, private-1, rare-1, big-1): the message lifts
// out of the dimmed chat, the six reactions sit above it and the actions under it. The row itself grows inside the
// list, so the other messages move apart and nothing is covered; the menu can never reach the write box.

/**
 * The dimmed layer over the part of the screen it is put in: `top` over the header (it also covers the status bar and,
 * on an iPad, the space either side of the chat column), `bottom` over the write box (down to the screen's edge),
 * `part` over anything between them (the no-connection banner). The
 * list dims itself (hold-list.tsx). A tap closes the menu; only the top one is read out, as "Close menu".
 */
export function HoldScrim({ edge, onClose }: { edge: 'top' | 'part' | 'bottom'; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const top = edge === 'top';
  // The colour fades with the menu; the touch area is there at once.
  const dim = <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: holdProgress }]} />;
  return (
    <>
      <Pressable
        testID={`hold-scrim-${edge}`}
        onPress={onClose}
        accessible={top}
        accessibilityRole="button"
        accessibilityLabel="Close menu"
        accessibilityElementsHidden={!top}
        importantForAccessibility={top ? 'yes' : 'no'}
        style={[StyleSheet.absoluteFill, top ? { top: -insets.top } : edge === 'bottom' ? { bottom: -insets.bottom } : null]}
      >
        {dim}
      </Pressable>
      {top ? (
        <>
          <Pressable onPress={onClose} accessible={false} importantForAccessibility="no" style={[styles.side, styles.sideLeft, { top: -insets.top }]}>
            {dim}
          </Pressable>
          <Pressable onPress={onClose} accessible={false} importantForAccessibility="no" style={[styles.side, styles.sideRight, { top: -insets.top }]}>
            {dim}
          </Pressable>
        </>
      ) : null}
    </>
  );
}

/** The six reactions in one row. They keep their size at every text size, so they always fit (picture big-1). */
export function ReactionTray({ mine, onPick }: { mine: ReactionKey | null; onPick: (key: ReactionKey) => void }) {
  const { scheme } = useTheme();
  return (
    <View style={[styles.tray, floatingTrayStyle(scheme)]} testID="reaction-tray">
      {REACTIONS.map((r) => {
        const on = r.key === mine;
        return (
          <Pressable
            key={r.key}
            testID={`tray-${r.key}`}
            accessibilityRole="button"
            accessibilityLabel={bubbleItemLabel(r, on)}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(r.key)}
            style={({ pressed }) => [styles.face, on && reactionPillStyle(true, scheme).face, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={styles.emoji} maxFontSizeMultiplier={1}>{r.emoji}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type HoldAction = { item: PhoneMenuItem; label: string; onPress: () => void };

const ICONS: Record<PhoneMenuItem, MenuIconName> = { reply: 'reply', copy: 'copy', edit: 'pencil', delete: 'bin', remove: 'bin', report: 'flag', block: 'block' };
const RED: ReadonlySet<PhoneMenuItem> = new Set(['delete', 'remove', 'block']);

/** The actions under the held message: one card, a row each, delete and block in red. */
export function ActionMenu({ actions }: { actions: readonly HoldAction[] }) {
  const { scheme } = useTheme();
  if (actions.length === 0) return null;
  return (
    <View style={[styles.menu, floatingTrayStyle(scheme)]} testID="hold-actions">
      {actions.map((a, i) => {
        const red = RED.has(a.item);
        return (
          <Fragment key={a.item}>
            {i > 0 ? <View style={[styles.divider, { backgroundColor: sheetDivider(scheme) }]} /> : null}
            <Pressable testID={`hold-${a.item}`} accessibilityRole="button" onPress={a.onPress} style={({ pressed }) => [styles.action, pressed && { opacity: pressedOpacity }]}>
              <MenuIcon name={ICONS[a.item]} color={sheetIconColor(scheme, red)} />
              <Text style={[sheetLabel(scheme, red), styles.actionLabel]}>{a.label}</Text>
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
}

/**
 * The held message in its own list row: the reactions, the bare bubble, the actions, all on the sender's side. While
 * the menu closes it can't be touched or read out.
 */
export function HeldMessage({ mine, first = true, initials = false, tray, menu, children, onClose, onLayout, ref }: { mine: boolean; first?: boolean; initials?: boolean; tray: ReactNode; menu: ReactNode; children: ReactNode; onClose: () => void; onLayout: () => void; ref: Ref<HostInstance> }) {
  const motion = useHeldMotion({ mine, first, initials });
  const side = mine ? styles.partMine : styles.partTheirs;
  return (
    <View ref={motion.rootRef} collapsable={false}>
      <ListDim />
      <View
        ref={ref}
        onLayout={onLayout}
        style={[styles.held, mine ? styles.heldMine : styles.heldTheirs]}
        testID="held-message"
        pointerEvents={motion.closing ? 'none' : 'auto'}
        accessibilityElementsHidden={motion.closing}
        importantForAccessibility={motion.closing ? 'no-hide-descendants' : 'auto'}
        accessibilityViewIsModal={!motion.closing}
        onAccessibilityEscape={onClose}
      >
        {tray ? <Animated.View style={[side, motion.tray]}>{tray}</Animated.View> : null}
        <View ref={motion.bubbleRef} collapsable={false} style={side}>
          <Animated.View style={[side, motion.bubble]}>{children}</Animated.View>
        </View>
        {menu ? <Animated.View style={[side, motion.menu]}>{menu}</Animated.View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: palette.scrim },
  // An iPad shows the chat in a centred column: the space beside it dims too. Tall enough for any screen.
  side: { position: 'absolute', width: 2000, height: 4000 },
  sideLeft: { right: '100%' },
  sideRight: { left: '100%' },
  tray: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: space[1], borderRadius: 28, borderWidth: 1 },
  face: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 26, lineHeight: 32 },
  menu: { minWidth: 240, maxWidth: '100%', borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  divider: { height: 1 },
  action: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4], paddingVertical: space[2.5] },
  actionLabel: { flexShrink: 1 },
  held: { gap: space[2] },
  heldMine: { alignItems: 'flex-end' },
  heldTheirs: { alignItems: 'flex-start' },
  // The full width, so the bubble's and the menu's own widths stay as they are.
  partMine: { alignSelf: 'stretch', alignItems: 'flex-end' },
  partTheirs: { alignSelf: 'stretch', alignItems: 'flex-start' },
});
