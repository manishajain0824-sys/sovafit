import { selectionProps } from '../../theme/selection';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { borderWidth, buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import { formatShortDate, localToday, parseScanForm, scanFields, type BuiltInMetricKey, type IsoDate, type ScanField } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import { SheetHeader, sheetFormTop, useScrolledUnder } from '@/components/ui/sheet-header';
import { useKeyboardPad } from '@/components/metrics/log-metric-sheet';
import { ScanSaveError, fetchScanFields, saveMyScan } from '@/lib/body-api';
import type { ShownError } from '@/lib/error-shown';
import { PAIR_MIN_WIDTH, fieldLabelParts, fieldRows, scanSections } from '@/lib/inbody-scan-logic';
import { stepWeightDate } from '@/lib/progress';
import { closeAsking } from '@/lib/use-discard-guard';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { contentMaxWidth, inputFill, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * "InBody scan": the client types in their InBody printout. The same fields, units, ranges and messages as the coach's
 * "Add a scan" on the website (packages/shared scan-form), only the fields the coach has on; segmental lean folds
 * away. Every value is optional, but at least one is needed. The date steps back from today (never past it). Opened
 * from You → Metrics, or from an InBody scan task (`task`): saving the scan completes that task.
 */
export function InBodyScanSheet({
  visible,
  task,
  onClose,
  onSaved,
}: {
  visible: boolean;
  /** The InBody scan task this scan answers (its current occurrence), or null. */
  task: { id: string; occurredOn: IsoDate | null } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { text, space, radius, device, sheetTitle, caret } = useTheme();
  const { workspace } = useSession();
  const workspaceId = workspace?.workspaceId ?? null;
  const units = useUnits();
  const today = localToday();
  const keyboardPad = useKeyboardPad(visible);
  const window = useWindowDimensions();
  // The form's inner width (the sheet is at most contentMaxWidth wide, less its side padding).
  const formWidth = Math.min(window.width, contentMaxWidth) - 2 * space[4];
  const header = useScrolledUnder();
  const [enabled, setEnabled] = useState<BuiltInMetricKey[] | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<ShownError | null>(null);
  const [date, setDate] = useState<IsoDate>(today);
  const [segmentalOpen, setSegmentalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // Made once per opening, so a retry after a dropped connection saves the same scan, not a second one.
  const [scanId, setScanId] = useState(() => randomUUID());

  useEffect(() => {
    if (!visible) return;
    setInputs({});
    setErrors({});
    setFormError(null);
    setDate(localToday());
    setSegmentalOpen(false);
    setScanId(randomUUID());
    if (!workspaceId) return;
    let live = true;
    void fetchScanFields(workspaceId).then((f) => {
      if (live) setEnabled(f);
    });
    return () => {
      live = false;
    };
  }, [visible, workspaceId]);

  const fields = units && enabled ? scanFields([], units, new Set(), enabled) : [];
  const { main, segmental } = scanSections(fields);
  const dirty = !saving && (Object.values(inputs).some((v) => v.trim() !== '') || date !== today);
  const close = () => closeAsking(dirty, onClose);
  const dateText = date === today ? `Today, ${formatShortDate(date, today)}` : formatShortDate(date, today);

  async function save() {
    if (savingRef.current || !units || !workspaceId) return;
    setFormError(null);
    const parsed = parseScanForm(inputs, fields, [], units);
    setErrors(parsed.ok ? {} : parsed.errors);
    if (!parsed.ok) {
      if (parsed.form) setFormError({ code: 'scan_empty', text: parsed.form });
      if (segmental.some((f) => parsed.errors[f.key])) setSegmentalOpen(true);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await saveMyScan({ id: scanId, workspaceId, measuredOn: date, values: parsed.values, task });
      onSaved();
      onClose();
    } catch (e) {
      const err = e instanceof ScanSaveError ? e : new ScanSaveError('Could not save your scan. Check your connection and try again.', 'scan_save_failed');
      setFormError({ code: err.code, text: err.message });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  // One box: its name above (bottom-aligned with its row neighbour's), the unit inside. Errors go under the row.
  const box = (f: ScanField) => {
    const { name, unit } = fieldLabelParts(f.label);
    const error = errors[f.key];
    return (
      <View key={f.key} style={[styles.flex, styles.boxColumn, { gap: space[1] }]}>
        <Text style={text('sectionHeading')}>{name}</Text>
        <View style={[styles.field, error ? styles.fieldError : null, { borderRadius: radius.input, paddingHorizontal: space[3.5], minHeight: buttonMinHeight[device] }]}>
          <TextInput
            selectionColor={caret}
            {...selectionProps}
            testID={`scan-input-${f.key}`}
            accessibilityLabel={unit ? `${name} in ${unit}` : name}
            value={inputs[f.key] ?? ''}
            onChangeText={(v) => {
              setInputs((s) => ({ ...s, [f.key]: v }));
              if (error)
                setErrors((all) => {
                  const rest = { ...all };
                  delete rest[f.key];
                  return rest;
                });
            }}
            keyboardType={f.whole ? 'number-pad' : 'decimal-pad'}
            placeholder="—"
            placeholderTextColor={palette.text2}
            style={[text('sectionHeading'), styles.input]}
          />
          {unit ? <Text style={[text('body'), styles.muted]}>{unit}</Text> : null}
        </View>
      </View>
    );
  };
  const rows = (list: readonly ScanField[]) =>
    fieldRows(list, formWidth).map((row) => (
      <View key={row.map((f) => f.key).join('+')} style={{ gap: space[1] }}>
        <View style={[styles.pair, { gap: space[3] }]}>
          {row.map(box)}
          {/* A lone last box keeps the width of its pair above. */}
          {row.length === 1 && formWidth >= PAIR_MIN_WIDTH ? <View style={styles.flex} /> : null}
        </View>
        {row.map((f) =>
          errors[f.key] ? (
            <ErrorText key={f.key} testID={`scan-error-${f.key}`} code="metric_invalid">
              {errors[f.key]}
            </ErrorText>
          ) : null,
        )}
      </View>
    ));

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty} onRequestClose={close}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={[styles.column, styles.flex, { paddingBottom: keyboardPad }]}>
          <SheetHeader scrolled={header.scrolled}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID="scan-sheet-title">
              InBody scan
            </Text>
            <CloseButton testID="scan-sheet-close" onPress={close} />
          </SheetHeader>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: sheetFormTop, paddingBottom: space[4], gap: space[4] }}
            keyboardShouldPersistTaps="handled"
            // The number pads have no Return key: dragging the form puts the keyboard away.
            keyboardDismissMode="on-drag"
            {...header.scrollProps}
          >
            <Text style={[text('body'), styles.muted]}>Type in the numbers from your InBody printout. Fill in what you have.</Text>

            <View style={{ gap: space[2] }}>
              <Text style={text('sectionHeading')}>Measured on</Text>
              <View style={[styles.row, styles.field, { borderRadius: radius.input, gap: space[1] }]}>
                <StepButton testID="scan-date-prev" direction="left" label="Previous day" onPress={() => setDate((d) => stepWeightDate(d, -1, localToday()))} />
                <Text testID="scan-date" style={[text('sectionHeading'), styles.dateText]} accessibilityLabel={`Measured on ${formatShortDate(date, today)}${date === today ? ', today' : ''}`}>
                  {dateText}
                </Text>
                <StepButton testID="scan-date-next" direction="right" label="Next day" disabled={date >= today} onPress={() => setDate((d) => stepWeightDate(d, 1, localToday()))} />
              </View>
            </View>

            {rows(main)}

            {segmental.length > 0 ? (
              <View style={{ gap: space[3] }}>
                <Pressable
                  testID="scan-segmental-toggle"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: segmentalOpen }}
                  onPress={() => setSegmentalOpen((o) => !o)}
                  style={({ pressed }) => [styles.row, styles.toggle, { gap: space[2] }, pressed && styles.pressed]}
                >
                  <Text style={[text('sectionHeading'), styles.flex]}>
                    Segmental lean <Text style={[text('caption'), styles.muted]}>optional</Text>
                  </Text>
                  <ChevronIcon size={18} direction={segmentalOpen ? 'down' : 'right'} />
                </Pressable>
                {segmentalOpen ? rows(segmental) : null}
              </View>
            ) : null}

            {formError ? (
              <ErrorText testID="scan-error" code={formError.code}>
                {formError.text}
              </ErrorText>
            ) : null}
          </ScrollView>
          <View style={{ padding: space[4] }}>
            <Divider edge="top" />
            <Button testID="scan-save" title="Save scan" onPress={() => void save()} busy={saving} disabled={units === null || workspaceId === null || enabled === null} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function StepButton({ direction, label, onPress, testID, disabled = false }: { direction: 'left' | 'right'; label: string; onPress: () => void; testID: string; disabled?: boolean }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <ChevronIcon direction={direction} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  // A row of boxes: each column stretches to the row's height and keeps its box at the bottom, so two boxes line up
  // when one name wraps.
  pair: { flexDirection: 'row', alignItems: 'stretch' },
  boxColumn: { minWidth: 0, justifyContent: 'flex-end' },
  muted: { color: palette.text2 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: borderWidth.secondaryButton, borderColor: palette.line, backgroundColor: inputFill },
  fieldError: { borderColor: palette.danger },
  input: { flex: 1, minWidth: 0, paddingVertical: 8 },
  dateText: { flex: 1, textAlign: 'center' },
  step: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  toggle: { minHeight: tapTarget.min },
  disabled: { opacity: 0.4 },
  pressed: { opacity: pressedOpacity },
});
