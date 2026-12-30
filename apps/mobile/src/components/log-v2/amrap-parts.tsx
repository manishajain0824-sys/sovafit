// AMRAP screens (PR 5): the pieces drawn in drawing-v16 / v12 / v9. Everything shown comes from the saved log
// (amrapClock and the log's own reps); nothing is counted here. Colours are the theme's tokens, so Light and Dark follow.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { AccentEdge } from '@/components/ui/accent-edge';
import { Divider } from '@/components/ui/divider';
import { CloseIcon } from '@/components/ui/icons';
import { BottomSheet, SheetScrollView } from '@/components/ui/bottom-sheet';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { splitColumns, type RoundTimeRow } from './amrap-logic';

export const AMRAP_MAX_FONT = logMaxFontScale(1.3);
const CLOCK_SIZE = 88;

export type ExRow = { id: string; name: string; reps: number; detail: ExerciseDetail | undefined };

export function PencilIcon({ size = 16, color = palette.primary }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M4 20l1-4L16.5 4.5a2 2 0 013 3L8 19l-4 1z" />
    </Svg>
  );
}
function PauseIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={palette.text} strokeWidth={2.6} strokeLinecap="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M9 5v14M15 5v14" />
    </Svg>
  );
}
export function PlayIcon({ size = 14, color = palette.onPrimary }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color} accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M7 4.5v15l13-7.5z" />
    </Svg>
  );
}
export function HandIcon({ size = 20, color = palette.primary }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M9 11V5a1.5 1.5 0 013 0v5m0-1.5a1.5 1.5 0 013 0V11m0-1a1.5 1.5 0 013 0v5a6 6 0 01-6 6h-1.5a5 5 0 01-4-2L4 14.5a1.5 1.5 0 012.3-1.9L9 15" />
    </Svg>
  );
}

/** A round pill in the top bar: icon + label ("Edit", "Pause"). */
function Pill({ label, icon, onPress, testID, disabled }: { label: string; icon: ReactNode; onPress: () => void; testID: string; disabled?: boolean }) {
  const { logText } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.pill, pressed && { opacity: pressedOpacity }, disabled && { opacity: 0.5 }]}
    >
      {icon}
      <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} numberOfLines={1} style={[logText('button'), styles.pillText]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The top bar: X on the left; Edit and Pause on the right while running, Edit alone while paused (and before 0 rounds too). */
export function TopBar({ title, onClose, closeLabel, edit, pause }: { title?: string | null; onClose: () => void; closeLabel: string; edit: (() => void) | null; pause: (() => void) | null }) {
  const { logText, space } = useTheme();
  return (
    <View style={[styles.bar, { paddingHorizontal: space[4], gap: space[2] }]}>
      <Pressable testID="amrap-close" onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} hitSlop={8} style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}>
        <CloseIcon size={14} />
      </Pressable>
      {title ? (
        <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} numberOfLines={1} style={[logText('body'), styles.title]}>
          {title}
        </Text>
      ) : (
        <View style={styles.flex} />
      )}
      {edit ? <Pill testID="amrap-edit" label="Edit" icon={<PencilIcon size={15} color={palette.text} />} onPress={edit} /> : null}
      {pause ? <Pill testID="amrap-pause" label="Pause" icon={<PauseIcon />} onPress={pause} /> : null}
    </View>
  );
}

/** The big clock (time passed), its bar, and "Paused" / "Time passed" with the time left. */
export function ClockBlock({ passed, left, fraction, paused }: { passed: string; left: string; fraction: number; paused: boolean }) {
  const { logText, space } = useTheme();
  return (
    <View style={{ paddingHorizontal: space[4], gap: space[1] }} accessible accessibilityLabel={`${paused ? 'Paused. ' : ''}${passed} passed, ${left} left`}>
      <Text testID="amrap-clock" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.15} style={[styles.clock, { color: paused ? palette.text : palette.copperText }]}>
        {passed}
      </Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }]} />
      </View>
      <View style={styles.between}>
        <Text testID="amrap-clock-label" maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.strong]}>
          {paused ? 'Paused' : 'Time passed'}
        </Text>
        <Text testID="amrap-left" maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.strong]}>
          {left} left
        </Text>
      </View>
    </View>
  );
}

/** One round's list, centred in the hero card: "5 Pull-ups". Two columns with order numbers for a long round. */
export function RoundList({ rows, own, long, largest }: { rows: readonly ExRow[]; own: boolean; long: boolean; largest: boolean }) {
  const { logText, space } = useTheme();
  const columns = splitColumns(rows, largest);
  const title = long ? 'One round · in this order' : own ? 'One round · your reps' : 'One round';
  return (
    <View testID="amrap-round-list" style={{ gap: space[1], alignItems: 'center' }}>
      <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.caps]}>
        {title}
      </Text>
      {long ? (
        <View style={styles.cols}>
          {columns.map((col, c) => (
            <View key={c} style={styles.colWrap}>
              {c === 1 ? <View style={styles.colRule} /> : null}
              <View style={styles.col}>
              {col.map((r) => {
                const n = rows.indexOf(r) + 1;
                return (
                  <View key={r.id} style={styles.longRow}>
                    <View style={styles.num}>
                      <Text maxFontSizeMultiplier={1.2} style={styles.numText}>{n}</Text>
                    </View>
                    <Text numberOfLines={1} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.flex, styles.strong]}>{r.name}</Text>
                    <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.reps]}>{r.reps}</Text>
                  </View>
                );
              })}
              </View>
            </View>
          ))}
        </View>
      ) : (
        rows.map((r) => (
          <Text key={r.id} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('sectionHeading'), styles.centreRow]} accessibilityLabel={`${r.reps} ${r.name}`}>
            <Text style={styles.reps}>{r.reps}</Text>
            {'  '}
            {r.name}
          </Text>
        ))
      )}
    </View>
  );
}

/** The round button: the rounds done, green with "Round N done in m:ss" for 2 s after a counted tap. */
export function RoundButton({ rounds, green, paused }: { rounds: number; green: boolean; paused: boolean }) {
  const { logText } = useTheme();
  const bg = paused ? palette.fill : green ? palette.success : palette.primary;
  const ink = paused ? palette.text : green ? palette.onSuccess : palette.onPrimary;
  return (
    <View style={styles.ringOuter} pointerEvents="none">
      {paused ? null : (
        <>
          <View style={[styles.halo, { backgroundColor: bg, opacity: 0.1, width: 190, height: 190, borderRadius: 95 }]} />
          <View style={[styles.halo, { backgroundColor: bg, opacity: 0.24, width: 168, height: 168, borderRadius: 84 }]} />
        </>
      )}
      <View testID="amrap-round-button" style={[styles.button, { backgroundColor: bg }, paused && { borderWidth: 1.5, borderColor: palette.line }]}>
        <Text testID="amrap-rounds" maxFontSizeMultiplier={1.15} style={[styles.bigCount, { color: ink }]}>
          {rounds}
        </Text>
        <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), { color: ink, fontFamily: fontFamilyFor('sans', 700) }]}>
          {rounds === 1 ? 'round done' : 'rounds done'}
        </Text>
      </View>
    </View>
  );
}

/** Round times card: the last rows, "Last time: 13 rounds" or "Your reps today" on the right. */
export function RoundTimes({ rows, right, empty, tall }: { rows: readonly RoundTimeRow[]; right: string | null; empty: boolean; tall: boolean }) {
  const { logText, space } = useTheme();
  return (
    <View testID="amrap-round-times" style={[styles.times, { padding: space[3] }, tall && styles.timesTall]}>
      <AccentEdge radius={16} width={3} tint={palette.primary} />
      <View style={styles.between}>
        <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.strong]}>Round times</Text>
        {right ? <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.strong]}>{right}</Text> : null}
      </View>
      {empty ? (
        <View style={styles.emptyTimes}>
          <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.soft]}>Your round times show up here</Text>
        </View>
      ) : (
        rows.map((r) => (
          <View key={r.label} accessible accessibilityLabel={r.spoken} style={styles.timeRow}>
            <View style={styles.rowLine} />
            <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong, r.green && { color: palette.successText }]}>{r.label}</Text>
            <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.strong, styles.tabular, r.green && { color: palette.successText }]}>{r.time}</Text>
          </View>
        ))
      )}
    </View>
  );
}

/** A reps stepper row: picture, name, - n +. */
export function StepRow({ name, detail, value, onStep, testID, canDown = true, canUp = true, picture = true }: { picture?: boolean; name: string; detail?: ExerciseDetail | undefined; value: number; onStep: (s: 1 | -1) => void; testID: string; canDown?: boolean; canUp?: boolean }) {
  const { logText, space } = useTheme();
  return (
    <View style={[styles.stepRow, { gap: space[2] }]}>
      <Divider edge="top" />
      {picture && (detail !== undefined || name) ? <ExerciseThumb name={name} detail={detail} testID={`${testID}-thumb`} size={44} rounded={10} /> : null}
      <Text numberOfLines={2} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('body'), styles.flex, styles.strong]}>{name}</Text>
      <Round testID={`${testID}-minus`} label={`Fewer ${name}`} glyph="−" onPress={() => onStep(-1)} disabled={!canDown} />
      <Text testID={`${testID}-value`} maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('sectionHeading'), styles.stepValue]}>{value}</Text>
      <Round testID={`${testID}-plus`} label={`More ${name}`} glyph="+" onPress={() => onStep(1)} disabled={!canUp} />
    </View>
  );
}
function Round({ glyph, label, onPress, testID, disabled }: { glyph: string; label: string; onPress: () => void; testID: string; disabled: boolean }) {
  return (
    <Pressable testID={testID} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => [styles.stepBtn, (pressed || disabled) && { opacity: disabled ? 0.35 : pressedOpacity }]}>
      <Text maxFontSizeMultiplier={1.2} style={styles.stepGlyph}>{glyph}</Text>
    </Pressable>
  );
}

/** The sheet shell: title with its X (Edit reps only; the End and Skip questions have their two buttons), a sub line, the content. */
export function SheetFrame({ visible, title, sub, onClose, children, testID, closeX = true, onDismiss }: { visible: boolean; title: string; sub?: string | null; onClose: () => void; children: ReactNode; testID: string; closeX?: boolean; onDismiss?: () => void }) {
  const { logText, space } = useTheme();
  return (
    // Tapping the dimmed screen does nothing (plan: only X or Done close it); Android Back and a pull down = X.
    <BottomSheet visible={visible} onClose={onClose} onDismiss={onDismiss} scrimCloses={false} dragToDismiss sheetTestID={testID} sheetStyle={[styles.sheet, { padding: space[4], gap: space[3] }]}>
      <View style={styles.between}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('sectionHeading'), styles.flex]}>{title}</Text>
        {closeX ? (
          <Pressable testID={`${testID}-x`} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} style={styles.close}>
            <CloseIcon size={14} />
          </Pressable>
        ) : null}
      </View>
      {sub ? <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.soft]}>{sub}</Text> : null}
      {/* The content scrolls when it is taller than the screen; without this a whole-sheet pull cuts off its end. */}
      <SheetScrollView style={styles.sheetRows} contentContainerStyle={{ gap: space[3] }} keyboardShouldPersistTaps="handled">
        {children}
      </SheetScrollView>
    </BottomSheet>
  );
}

export const OWN_REPS_NOTE = 'With your own reps, this score is not compared with your earlier scores.';
export const PAUSED_ONLY_NOTE = 'The clock is paused while you edit.';
export const PAUSED_NOTE = `${PAUSED_ONLY_NOTE} ${OWN_REPS_NOTE}`;

export function Note({ children }: { children: string }) {
  const { logText, space } = useTheme();
  return (
    <View style={[styles.note, { padding: space[3] }]}>
      <Text maxFontSizeMultiplier={AMRAP_MAX_FONT} style={[logText('caption'), styles.noteText]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetRows: { flexGrow: 0 },
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  pill: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.card, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  clock: { width: '100%', textAlign: 'center', fontSize: CLOCK_SIZE, lineHeight: CLOCK_SIZE * 1.15, fontFamily: fontFamilyFor('sans', 700), fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, backgroundColor: palette.track, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: palette.primary },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  soft: { color: palette.text2 },
  caps: { color: palette.text2, letterSpacing: 1, textTransform: 'uppercase', fontFamily: fontFamilyFor('sans', 700) },
  centreRow: { color: palette.text, textAlign: 'center' },
  reps: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 800), fontVariant: ['tabular-nums'] },
  cols: { flexDirection: 'row', alignSelf: 'stretch', gap: 12 },
  col: { flex: 1, gap: 6 },
  colWrap: { flex: 1, flexDirection: 'row', gap: 12 },
  colRule: { width: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  longRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  num: { width: 18, height: 18, borderRadius: 9, backgroundColor: palette.track, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 10, color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  ringOuter: { width: 190, height: 190, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  halo: { position: 'absolute' },
  button: { position: 'absolute', width: 146, height: 146, borderRadius: 73, alignItems: 'center', justifyContent: 'center' },
  bigCount: { fontSize: 64, lineHeight: 70, fontFamily: fontFamilyFor('sans', 800), fontVariant: ['tabular-nums'] },
  times: { borderRadius: 16, backgroundColor: palette.card, overflow: 'hidden' },
  timesTall: { minHeight: 166 },
  emptyTimes: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  rowLine: { position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  tabular: { fontVariant: ['tabular-nums'] },
  stepRow: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  stepBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  stepGlyph: { fontSize: 20, color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  stepValue: { minWidth: 38, textAlign: 'center', color: palette.text },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: palette.bg },
  note: { borderRadius: 12, backgroundColor: palette.fill },
  noteText: { color: palette.text },
});
