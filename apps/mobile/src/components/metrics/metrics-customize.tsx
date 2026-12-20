import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import {
  clientMetricItems,
  clientPrefsOf,
  customMetricGroups,
  metricUnit,
  moveClientMetric,
  moveClientMetricTo,
  setClientMetricShown,
  type ClientMetricItem,
  type MetricEntry,
  type MetricGroupId,
  type MetricTileKey,
} from '@caltracker/shared';
import { MoreIcon } from '@/components/food/icons';
import { AddMetricSheet, ChangeMetricGroupSheet, RenameMetricSheet } from '@/components/metrics/add-metric-sheet';
import { useDeleteOwnMetric } from '@/components/metrics/delete-own-metric';
import { SwitchTrack } from '@/components/metrics/parts';
import { LoadState } from '@/components/progress/parts';
import { Button, Card, ErrorText, Screen, useScrollLock } from '@/components/ui';
import { listCardStyle } from '@/components/ui/painter-body';
import { Divider } from '@/components/ui/divider';
import { ChevronIcon } from '@/components/ui/icons';
import { MenuSheet, type MenuAnchor } from '@/components/ui/menu-sheet';
import { BackButton } from '@/components/ui/nav-buttons';
import { dragIndex, dragShift, type RowBox } from '@/lib/drag-reorder';
import { tapHaptic } from '@/lib/log-notifications';
import { METRIC_PREFS_FAILED, saveMyMetricPrefs } from '@/lib/metrics-api';
import { METRIC_OWNER_LINE, requiredByText } from '@/lib/metrics-view';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useMetricsBundle, usePullRefresh } from '@/lib/use-progress-data';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { elevatedFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;

/** The drag handle: three short lines. */
function GripIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={2.2} strokeLinecap="round" {...hidden}>
      <Path d="M5 8h14M5 12h14M5 16h14" />
    </Svg>
  );
}

/** How long a finger rests on the handle before the row lifts (a quick swipe there still scrolls nothing away). */
const LIFT_MS = 220;

/** A padlock, where a required row's switch would be. */
function LockIcon({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Rect x={5} y={11} width={14} height={10} rx={2} />
      <Path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  );
}

/**
 * Metrics › Customize (owner, 5 Dec): the client's own order and hidden metrics, for the Metrics screen and the Log a
 * metric chips. A metric the coach requires shows a lock and "Required by <coach>": always shown, never deleted, but it
 * moves. Others: a switch shows or hides it (its entries stay), ↑ / ↓ move it, and so does a long press on the ≡ handle
 * then a drag (coach, 8 Dec; React Native's own PanResponder, lib/drag-reorder.ts; the arrows stay for VoiceOver). The client's
 * own metrics also have ⋯ (Rename…, Change group…, Delete…: deleting removes its entries too, after a confirm, with Undo), and
 * "+ Add your own metric" adds one. Every change saves at once, in order (save_my_metric_prefs).
 */
export function MetricsCustomizeScreen() {
  const { text, space } = useTheme();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const units = useUnits();
  const coach = useCoachProfile();
  const coachFirst = coach?.name.split(' ')[0] ?? null;
  const pull = usePullRefresh();
  const [savedKey, setSavedKey] = useState(0);
  const reload = useCallback(() => setSavedKey((k) => k + 1), []);
  const metrics = useMetricsBundle(pull.refreshKey + savedKey);
  const [items, setItems] = useState<ClientMetricItem[] | null>(null);
  const [error, setError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [regrouping, setRegrouping] = useState<{ id: string; name: string; group: MetricGroupId } | null>(null);
  const [menu, setMenu] = useState<{ item: ClientMetricItem; anchor: MenuAnchor | null } | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const deleting = useDeleteOwnMetric(reload);

  useEffect(() => {
    if (metrics.data) setItems(clientMetricItems(metrics.data.layout, metrics.data.customs, metrics.data.prefs));
  }, [metrics.data]);

  /** Shows the change at once and saves it after every earlier one. */
  function apply(next: ClientMetricItem[]) {
    if (!workspaceId) return;
    setItems(next);
    setError(false);
    const prefs = clientPrefsOf(next);
    queue.current = queue.current
      .then(() => saveMyMetricPrefs(workspaceId, prefs))
      .catch(() => setError(true));
  }

  const shownItems = (items ?? []).filter((i) => i.def.key !== deleting.hiddenKey);
  const entryCount = (key: MetricTileKey) => (metrics.data?.entries ?? []).filter((e: MetricEntry<MetricTileKey>) => e.metricKey === key).length;

  // Drag to reorder: each row's box in the list, the row being dragged and the place it hovers over.
  const boxes = useRef<RowBox[]>([]);
  const dragY = useRef(new Animated.Value(0)).current;
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const live = useRef({ items, shownItems });
  live.current = { items, shownItems };
  const dragStart = useCallback(
    (index: number) => {
      dragY.setValue(0);
      setDrag({ from: index, to: index });
    },
    [dragY],
  );
  const dragMove = useCallback(
    (dy: number) => {
      const d = dragRef.current;
      if (!d) return;
      dragY.setValue(dy);
      const to = dragIndex(boxes.current, d.from, dy);
      if (to !== d.to) {
        tapHaptic();
        setDrag({ from: d.from, to });
      }
    },
    [dragY],
  );
  const dragEnd = useCallback(() => {
    const d = dragRef.current;
    setDrag(null);
    dragY.setValue(0);
    const { items: all, shownItems: rows } = live.current;
    if (!d || d.to === d.from || !all) return;
    const moving = rows[d.from];
    const target = rows[d.to];
    if (!moving || !target) return;
    apply(moveClientMetricTo(all, moving.def.key, all.findIndex((i) => i.def.key === target.def.key)));
    // apply reads workspaceId (a dependency); the latest items come from the ref.
  }, [dragY, workspaceId]);

  function move(item: ClientMetricItem, by: -1 | 1) {
    if (!items) return;
    // Skip over a metric being deleted (it is out of sight), so one tap always moves past a row on screen.
    let next = moveClientMetric(items, item.def.key, by);
    const at = next.findIndex((i) => i.def.key === item.def.key);
    if (next[at - by]?.def.key === deleting.hiddenKey) next = moveClientMetric(next, item.def.key, by);
    apply(next);
  }

  return (
    <Screen refreshing={pull.refreshing} onRefresh={pull.onRefresh} footer={deleting.toast}>
      <View style={{ gap: space[4] }}>
        <View style={[styles.row, { gap: space[2] }]}>
          <BackButton testID="metrics-customize-back" fallback="/progress-detail/metrics" />
          <Text style={text('screenTitle')} accessibilityRole="header">
            Customize metrics
          </Text>
        </View>
        <Text style={text('body')}>Choose what shows on Metrics and in Log a metric, and in what order. Hiding a metric keeps its entries.</Text>

        <LoadState status={metrics.status} hasData={items !== null} onRetry={pull.onRefresh} busy={pull.refreshing} />
        {error ? (
          <ErrorText testID="metrics-customize-error" code="metric_layout_save_failed">
            {METRIC_PREFS_FAILED}
          </ErrorText>
        ) : null}

        {items ? (
          <Card variant="hero" style={listCardStyle} testID="metrics-customize-list">
            {shownItems.map((item, i) => (
              <CustomizeRow
                key={item.def.key}
                index={i}
                dragging={drag?.from === i}
                dragY={dragY}
                shift={drag ? dragShift(boxes.current, i, drag.from, drag.to) : 0}
                onBox={(box) => {
                  boxes.current[i] = box;
                }}
                onDragStart={dragStart}
                onDragMove={dragMove}
                onDragEnd={dragEnd}
                item={item}
                note={
                  item.required
                    ? requiredByText(coachFirst)
                    : item.own
                      ? METRIC_OWNER_LINE.you
                      : item.def.custom
                        ? METRIC_OWNER_LINE.coach
                        : units
                          ? metricUnit(item.def, units)
                          : ''
                }
                first={i === 0}
                last={i === shownItems.length - 1}
                onMove={(by) => move(item, by)}
                onToggle={() => apply(setClientMetricShown(items, item.def.key, !item.shown))}
                onMore={(anchor) => setMenu({ item, anchor })}
              />
            ))}
          </Card>
        ) : null}

        {userId && workspaceId && units && items ? (
          <Button testID="metrics-customize-add" variant="secondary" title="+ Add your own metric" onPress={() => setAddOpen(true)} />
        ) : null}
      </View>

      {userId && workspaceId && units ? (
        <AddMetricSheet
          visible={addOpen}
          workspaceId={workspaceId}
          userId={userId}
          units={units}
          customs={metrics.data?.customs ?? []}
          onClose={() => setAddOpen(false)}
          onAdded={() => {
            setAddOpen(false);
            reload();
          }}
        />
      ) : null}

      <RenameMetricSheet metric={renaming} customs={metrics.data?.customs ?? []} onClose={() => setRenaming(null)} onRenamed={reload} />
      <ChangeMetricGroupSheet metric={regrouping} onClose={() => setRegrouping(null)} onChanged={reload} />

      <MenuSheet
        title={menu ? menu.item.def.label : null}
        anchor={menu?.anchor ?? null}
        onClose={() => setMenu(null)}
        cancelTestID="metrics-customize-menu-cancel"
        items={
          menu
            ? [
                {
                  label: 'Rename…',
                  icon: 'pencil',
                  testID: 'metrics-customize-rename',
                  onPress: () => setRenaming({ id: menu.item.def.key.slice('custom:'.length), name: menu.item.def.label }),
                },
                {
                  label: 'Change group…',
                  icon: 'swap',
                  testID: 'metrics-customize-group',
                  onPress: () =>
                    setRegrouping({
                      id: menu.item.def.key.slice('custom:'.length),
                      name: menu.item.def.label,
                      group: customMetricGroups(metrics.data?.customs ?? [])[menu.item.def.key] ?? 'other',
                    }),
                },
                {
                  label: 'Delete…',
                  icon: 'bin',
                  testID: 'metrics-customize-delete',
                  destructive: true,
                  onPress: () => deleting.ask({ key: menu.item.def.key, label: menu.item.def.label }, entryCount(menu.item.def.key)),
                },
              ]
            : []
        }
      />
    </Screen>
  );
}

function CustomizeRow({
  index,
  dragging,
  dragY,
  shift,
  onBox,
  onDragStart,
  onDragMove,
  onDragEnd,
  item,
  note,
  first,
  last,
  onMove,
  onToggle,
  onMore,
}: {
  index: number;
  /** This row is being dragged: it follows the finger (dragY), lifted. */
  dragging: boolean;
  dragY: Animated.Value;
  /** Another row is being dragged over: this one moves aside by this much. */
  shift: number;
  onBox: (box: RowBox) => void;
  onDragStart: (index: number) => void;
  onDragMove: (dy: number) => void;
  onDragEnd: () => void;
  item: ClientMetricItem;
  note: string;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  onToggle: () => void;
  onMore: (anchor: MenuAnchor | null) => void;
}) {
  const { text, space, lift } = useTheme();
  const moreRef = useRef<ComponentRef<typeof View>>(null);
  const { key, label } = item.def;
  const lockScroll = useScrollLock();
  // The handle: a resting finger lifts the row after LIFT_MS, then it follows the finger; moving first does nothing.
  const latest = useRef({ index, onDragStart, onDragMove, onDragEnd, lockScroll });
  latest.current = { index, onDragStart, onDragMove, onDragEnd, lockScroll };
  // The long-press timer, kept outside the responder so unmounting the row can clear it.
  const liftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pan = useMemo(() => {
    let active = false;
    let stopped = false;
    const end = () => {
      if (liftTimer.current) clearTimeout(liftTimer.current);
      liftTimer.current = null;
      if (active) {
        latest.current.lockScroll(false);
        latest.current.onDragEnd();
      }
      active = false;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => active,
      onPanResponderTerminationRequest: () => !active,
      onPanResponderGrant: () => {
        stopped = false;
        liftTimer.current = setTimeout(() => {
          liftTimer.current = null;
          if (stopped) return;
          active = true;
          tapHaptic();
          latest.current.lockScroll(true);
          latest.current.onDragStart(latest.current.index);
        }, LIFT_MS);
      },
      onPanResponderMove: (_e, g) => {
        if (active) latest.current.onDragMove(g.dy);
        else if (Math.abs(g.dy) > 8 || Math.abs(g.dx) > 8) {
          stopped = true;
          if (liftTimer.current) clearTimeout(liftTimer.current);
          liftTimer.current = null;
        }
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  }, []);
  useEffect(
    () => () => {
      // A row that goes mid-press (deleted, list reloaded) never lifts later.
      if (liftTimer.current) clearTimeout(liftTimer.current);
      liftTimer.current = null;
      latest.current.lockScroll(false);
    },
    [],
  );
  return (
    <Animated.View
      testID={`metrics-customize-row-${key}`}
      onLayout={(e) => onBox({ y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })}
      style={[
        dragging ? [styles.lifted, lift('elevated'), { transform: [{ translateY: dragY }, { scale: 1.02 }] }] : shift !== 0 ? { transform: [{ translateY: shift }] } : null,
      ]}
    >
      <Divider edge="bottom" />
      <View style={[styles.row, styles.item, { gap: space[1], paddingVertical: space[2] }]}>
        <View testID={`metrics-customize-drag-${key}`} style={styles.handle} {...hidden} {...pan.panHandlers}>
          <GripIcon />
        </View>
        <View style={[styles.flex, { gap: 2 }]}>
          <Text style={[text('sectionHeading'), !item.shown && styles.muted]}>{label}</Text>
          {note ? (
            <View style={[styles.row, { gap: space[1] }]}>
              <Text style={text('caption')} testID={`metrics-customize-note-${key}`}>
                {item.shown || item.required ? note : `Hidden${note ? ` · ${note}` : ''}`}
              </Text>
            </View>
          ) : !item.shown ? (
            <Text style={text('caption')}>Hidden</Text>
          ) : null}
        </View>
        <IconButton testID={`metrics-customize-up-${key}`} label={`Move ${label} up`} disabled={first} onPress={() => onMove(-1)}>
          <ChevronIcon direction="up" size={18} color={first ? palette.text2 : palette.ink} />
        </IconButton>
        <IconButton testID={`metrics-customize-down-${key}`} label={`Move ${label} down`} disabled={last} onPress={() => onMove(1)}>
          <ChevronIcon direction="down" size={18} color={last ? palette.text2 : palette.ink} />
        </IconButton>
        {item.own ? (
          <Pressable
            ref={moreRef}
            testID={`metrics-customize-more-${key}`}
            accessibilityRole="button"
            accessibilityLabel={`More for ${label}`}
            onPress={() => {
              const dots = moreRef.current;
              if (!dots) return onMore(null);
              dots.measureInWindow((x, y, width, height) => onMore({ x, y, width, height }));
            }}
            style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
          >
            <MoreIcon />
          </Pressable>
        ) : null}
        {item.required ? (
          <View style={[styles.icon, styles.lockSlot]} testID={`metrics-customize-lock-${key}`} accessible accessibilityLabel={`${label}, ${note}`}>
            <LockIcon size={20} />
          </View>
        ) : (
          <Pressable
            testID={`metrics-customize-switch-${key}`}
            accessibilityRole="switch"
            accessibilityLabel={`Show ${label}`}
            accessibilityState={{ checked: item.shown }}
            onPress={onToggle}
            style={({ pressed }) => [styles.switch, pressed && styles.pressed]}
          >
            <SwitchTrack on={item.shown} />
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

function IconButton({ testID, label, disabled, onPress, children }: { testID: string; label: string; disabled: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, disabled && styles.disabled, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The ≡ handle at the row's left edge (a long press there, then drag).
  handle: { minHeight: tapTarget.min, width: 32, marginLeft: -6, alignItems: 'center', justifyContent: 'center' },
  // The row being dragged: above the others, on the card's own colour.
  lifted: { zIndex: 2, backgroundColor: elevatedFill, borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  item: { minHeight: 64 },
  muted: { color: palette.text2 },
  icon: { minHeight: tapTarget.min, minWidth: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  lockSlot: { width: 52 + 8 },
  switch: { minHeight: tapTarget.min, justifyContent: 'center', paddingLeft: 8 },
  pressed: { opacity: pressedOpacity },
  // A first ↑ or last ↓: clearly out of use in both themes.
  disabled: { opacity: 0.3 },
});
