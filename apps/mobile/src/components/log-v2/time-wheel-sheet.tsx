// Logger v2: the 3-wheel time picker (Luis #54 set time field, #72 set timer; the coach builder has the same idea, #34).
// Wheel 1 = presets (15 s ... 10 min), wheel 2 = minutes, wheel 3 = seconds. A preset moves the other two wheels;
// spinning them sets the exact time. One sheet for both uses: only the title and the button's words change.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { SheetHeader } from '@/components/ui/nav-buttons';
import { TIME_PRESETS, WHEEL_MAX_MINUTES, joinWheel, presetIndex, presetLabel, splitWheel, wheelIndexAt } from '@/lib/time-wheel';
import { fontFamilyFor } from '@/theme/fonts';
import { contentMaxWidth, palette, sheetFill } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
const ROW = 48;
const VISIBLE = 5;

type Item = { key: string; label: string };
const minutesFor = (max: number): Item[] => Array.from({ length: Math.max(WHEEL_MAX_MINUTES, max) + 1 }, (_, i) => ({ key: String(i), label: String(i) }));
const SECONDS: Item[] = Array.from({ length: 60 }, (_, i) => ({ key: String(i), label: String(i).padStart(2, '0') }));
// Row 0 of the preset wheel is a resting place that changes nothing.
const PRESETS: Item[] = [{ key: 'none', label: 'Presets' }, ...TIME_PRESETS.map((s) => ({ key: String(s), label: presetLabel(s) }))];

function Wheel({ testID, title, items, index, onIndex, nudge }: { testID: string; title: string; items: Item[]; index: number; onIndex: (i: number) => void; nudge: number }) {
  const { logText: text } = useTheme();
  const ref = useRef<ScrollViewInstance>(null);
  // Follows the value (opening, or a preset moving it): the picked row in the middle band. `nudge` re-runs it when the
  // sheet reopens on the same numbers.
  useEffect(() => {
    ref.current?.scrollTo({ y: index * ROW, animated: false });
  }, [index, nudge]);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => onIndex(wheelIndexAt(e.nativeEvent.contentOffset.y, ROW, items.length));
  return (
    <View style={styles.column}>
      <Text style={[text('caption'), styles.colTitle]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      <View style={styles.wheel}>
        <View pointerEvents="none" style={styles.band} />
        <ScrollView
          ref={ref}
          testID={testID}
          showsVerticalScrollIndicator={false}
          snapToInterval={ROW}
          decelerationRate="fast"
          onMomentumScrollEnd={settle}
          contentContainerStyle={{ paddingVertical: ROW * ((VISIBLE - 1) / 2) }}
          accessibilityRole="adjustable"
          accessibilityLabel={`${title}, ${items[index]?.label ?? ''}`}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => onIndex(Math.min(items.length - 1, Math.max(0, index + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
        >
          {items.map((it, i) => (
            <Pressable key={it.key} testID={`${testID}-${it.key}`} onPress={() => onIndex(i)} style={styles.row} accessible={false}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[text('sectionHeading'), styles.item, it.key === 'none' && styles.faded, i === index && styles.picked]}
              >
                {it.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

export function TimeWheelSheet({
  visible,
  title,
  seconds,
  confirmLabel,
  onConfirm,
  onClear,
  onClose,
}: {
  visible: boolean;
  title: string;
  /** The time the wheels open on; null is 0:00. */
  seconds: number | null;
  confirmLabel: string;
  onConfirm: (seconds: number) => void;
  /** A set's time can be cleared; the timer has no such button. */
  onClear?: () => void;
  onClose: () => void;
}) {
  const { space } = useTheme();
  const start = useMemo(() => splitWheel(seconds), [seconds]);
  const [minutes, setMinutes] = useState(start.minutes);
  const [secs, setSecs] = useState(start.seconds);
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    if (!visible) return;
    setMinutes(start.minutes);
    setSecs(start.seconds);
    setOpened((n) => n + 1);
  }, [visible, start]);
  const minuteItems = useMemo(() => minutesFor(start.minutes), [start.minutes]);
  const total = joinWheel(minutes, secs);
  const preset = presetIndex(total) + 1;
  const pickPreset = (i: number) => {
    if (i === 0) return;
    const p = splitWheel(TIME_PRESETS[i - 1]);
    setMinutes(p.minutes);
    setSecs(p.seconds);
  };
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        <View style={[styles.sheet, { padding: space[4], gap: space[4] }]}>
          <SheetHeader title={title} closeTestID="time-wheel-close" titleTestID="time-wheel-title" onClose={onClose} sans />
          <View style={styles.wheels}>
            <Wheel testID="wheel-presets" title="Presets" items={PRESETS} index={preset} onIndex={pickPreset} nudge={opened} />
            <Wheel testID="wheel-minutes" title="Minutes" items={minuteItems} index={minutes} onIndex={setMinutes} nudge={opened} />
            <Wheel testID="wheel-seconds" title="Seconds" items={SECONDS} index={secs} onIndex={setSecs} nudge={opened} />
          </View>
          <Button testID="time-wheel-confirm" title={confirmLabel} disabled={total === 0} onPress={() => onConfirm(total)} />
          {onClear ? <Button testID="time-wheel-clear" title="Clear time" variant="secondary" onPress={onClear} /> : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: sheetFill },
  sheet: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  wheels: { flexDirection: 'row', gap: 8 },
  column: { flex: 1, gap: 4 },
  colTitle: { color: palette.text2, textAlign: 'center' },
  wheel: { height: ROW * VISIBLE, overflow: 'hidden' },
  band: { position: 'absolute', left: 0, right: 0, top: ROW * ((VISIBLE - 1) / 2), height: ROW, borderRadius: 12, backgroundColor: palette.fill },
  row: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  item: { color: palette.text2, fontFamily: fontFamilyFor('sans', 500), fontVariant: ['tabular-nums'], textAlign: 'center' },
  picked: { color: palette.text, fontFamily: fontFamilyFor('sans', 800) },
  faded: { fontSize: 14 },
});
