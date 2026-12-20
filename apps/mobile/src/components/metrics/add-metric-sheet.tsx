import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import {
  CUSTOM_METRIC_KINDS,
  CUSTOM_METRIC_KIND_LABELS,
  METRIC_GROUP_IDS,
  METRIC_GROUP_LABELS,
  customMetricKey,
  validateClientMetric,
  validateCustomMetricName,
  type CustomMetricKind,
  type CustomMetricRecord,
  type MetricGroupId,
  type MetricTileKey,
  type Units,
} from '@caltracker/shared';
import { Button, ErrorText, TextField } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import { SheetHeader, sheetFormTop, useScrolledUnder } from '@/components/ui/sheet-header';
import type { ShownError } from '@/lib/error-shown';
import { METRIC_ADD_FAILED, METRIC_REGROUP_FAILED, METRIC_RENAME_FAILED, MetricNameTakenError, addMyMetric, nameTakenMessage, renameMyMetric, setMyMetricGroup } from '@/lib/metrics-api';
import { addMetricHint } from '@/lib/metrics-view';
import { closeAsking } from '@/lib/use-discard-guard';
import { chipOffEdge, chipOnEdge, chipOnFill, chipOnPageText, contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useKeyboardPad } from './log-metric-sheet';

const NAME_MAX = 40;
const UNIT_MAX = 10;
const NAME_INVALID = 'Enter a name of up to 40 characters.';
const UNIT_INVALID = 'Enter a unit of up to 10 characters.';
/** Decimal places a client's metric may show (custom_metrics.decimals: 0-2), each shown as an example. */
const DECIMAL_CHOICES = [0, 1, 2] as const;
const DECIMAL_EXAMPLE: Record<number, string> = { 0: '12', 1: '12.5', 2: '12.25' };

/** A problem with the name itself (too long, or taken): shown under the Name field, which gets the error border. */
function nameError(error: ShownError | null): ShownError | null {
  return error && (error.code === 'measure_name_invalid' || error.code === 'measure_name_taken') ? error : null;
}

/**
 * "Add a metric" (approved app-add board): the client's own metric, for them alone. Name, what it is measured as
 * (Length / Weight / Percent / Number; a number may have its own unit, like reps), decimal places (12 / 12.5 / 12.25,
 * 1 unless changed), the Metrics group it shows under (Body / Fitness / Heart and sleep / Other, Other unless changed;
 * MJ 19 Dec), then Add metric.
 */
export function AddMetricSheet({
  visible,
  workspaceId,
  userId,
  units,
  customs,
  onClose,
  onAdded,
}: {
  visible: boolean;
  workspaceId: string;
  userId: string;
  units: Units;
  /** The custom metrics the client can see (to tell their own name clash from the coach's). */
  customs: readonly CustomMetricRecord[];
  onClose: () => void;
  onAdded: (key: MetricTileKey) => void;
}) {
  const { text, space, radius, hairline } = useTheme();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CustomMetricKind>('length');
  const [unit, setUnit] = useState('');
  const [decimals, setDecimals] = useState(1);
  const [group, setGroup] = useState<MetricGroupId>('other');
  const [error, setError] = useState<ShownError | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setName('');
    setKind('length');
    setUnit('');
    setDecimals(1);
    setGroup('other');
    setError(null);
  }, [visible]);

  const dirty = !saving && (name.trim() !== '' || unit.trim() !== '');
  const close = () => closeAsking(dirty, onClose);

  async function add() {
    if (savingRef.current) return;
    const input = { name, kind, unitLabel: kind === 'number' ? unit : undefined, decimals };
    const checked = validateClientMetric(input);
    if (!checked.ok) {
      setError(checked.code === 'measure_unit_too_long' ? { code: checked.code, text: UNIT_INVALID } : { code: 'measure_name_invalid', text: NAME_INVALID });
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const { id } = await addMyMetric(workspaceId, userId, { ...input, group });
      onAdded(customMetricKey(id));
    } catch (e) {
      setError(e instanceof MetricNameTakenError ? { code: 'measure_name_taken', text: await nameTakenMessage(input.name, customs) } : { code: 'measure_add_failed', text: METRIC_ADD_FAILED });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <SheetFrame
      visible={visible}
      dirty={dirty}
      onClose={close}
      title="Add a metric"
      testID="add-metric"
      // Nothing to add until there is a name.
      footer={<Button testID="add-metric-save" title="Add metric" onPress={() => void add()} busy={saving} disabled={name.trim() === ''} />}
    >
      <TextField
        label="Name"
        testID="add-metric-name"
        value={name}
        onChangeText={(v) => {
          setName(v);
          if (error) setError(null);
        }}
        maxLength={NAME_MAX}
        error={nameError(error)?.code}
        errorText={nameError(error)?.text}
        autoFocus
        autoCapitalize="sentences"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
      />
      <View style={{ gap: space[2.5] }}>
        <Text style={text('sectionHeading')}>Measured as</Text>
        <View style={[styles.wrap, { gap: space[2] }]} accessibilityRole="radiogroup" accessibilityLabel="Measured as">
          {CUSTOM_METRIC_KINDS.map((k) => {
            const on = k === kind;
            return (
              <Pressable
                key={k}
                testID={`add-metric-kind-${k}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setKind(k);
                  if (error) setError(null);
                }}
                // Tighter sides than the log sheet's chips and sharing the width, so the four fit one row on an iPhone (still 44 pt tall).
                style={({ pressed }) => [styles.chip, styles.kindChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5] }, on ? styles.chipOn : styles.chipOff, hairline(), pressed && styles.pressed]}
              >
                <Text style={[text('sectionHeading'), on && styles.onText]}>{CUSTOM_METRIC_KIND_LABELS[k]}</Text>
              </Pressable>
            );
          })}
        </View>
        <View>
          <Text style={text('caption')} testID="add-metric-hint">
            {addMetricHint(kind, units)}
          </Text>
          {kind !== 'number' ? <Text style={text('caption')}>Number lets you add a unit, like reps.</Text> : null}
        </View>
      </View>
      {kind === 'number' ? (
        <TextField
          label="Unit (optional)"
          testID="add-metric-unit"
          value={unit}
          onChangeText={(v) => {
            setUnit(v);
            if (error) setError(null);
          }}
          maxLength={UNIT_MAX}
          placeholder="like reps"
          autoCapitalize="none"
          autoComplete="off"
          textContentType="none"
        />
      ) : null}
      <View style={{ gap: space[2.5] }}>
        <Text style={text('sectionHeading')}>Decimal places</Text>
        <View style={[styles.wrap, { gap: space[2] }]} accessibilityRole="radiogroup" accessibilityLabel="Decimal places">
          {DECIMAL_CHOICES.map((d) => {
            const on = d === decimals;
            return (
              <Pressable
                key={d}
                testID={`add-metric-decimals-${d}`}
                accessibilityRole="radio"
                accessibilityLabel={`${d} decimal places, like ${DECIMAL_EXAMPLE[d]}`}
                accessibilityState={{ selected: on }}
                onPress={() => setDecimals(d)}
                style={({ pressed }) => [styles.chip, styles.kindChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5] }, on ? styles.chipOn : styles.chipOff, hairline(), pressed && styles.pressed]}
              >
                <Text style={[text('sectionHeading'), on && styles.onText]}>{DECIMAL_EXAMPLE[d]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <GroupChoice value={group} onChange={setGroup} testID="add-metric-group" />
      {error && !nameError(error) ? (
        <ErrorText testID="add-metric-error" code={error.code}>
          {error.text}
        </ErrorText>
      ) : null}
      <Text style={text('body')}>Only you and your coach see this metric.</Text>
    </SheetFrame>
  );
}

/** Rename… on the client's own metric (its ⋯ menu): the name, then Save name. */
export function RenameMetricSheet({
  metric,
  customs,
  onClose,
  onRenamed,
}: {
  /** The metric being renamed; null hides the sheet. */
  metric: { id: string; name: string } | null;
  /** The custom metrics the client can see (to tell their own name clash from the coach's). */
  customs: readonly CustomMetricRecord[];
  onClose: () => void;
  onRenamed: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<ShownError | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!metric) return;
    setName(metric.name);
    setError(null);
  }, [metric]);

  const dirty = !saving && metric !== null && name.trim() !== metric.name.trim();
  const close = () => closeAsking(dirty, onClose);

  async function save() {
    if (savingRef.current || !metric) return;
    const checked = validateCustomMetricName(name);
    if (!checked.ok) {
      setError({ code: 'measure_name_invalid', text: NAME_INVALID });
      return;
    }
    if (checked.value === metric.name) {
      onClose();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await renameMyMetric(metric.id, checked.value);
      onRenamed();
      onClose();
    } catch (e) {
      setError(e instanceof MetricNameTakenError ? { code: 'measure_name_taken', text: await nameTakenMessage(checked.value, customs, metric.id) } : { code: 'measure_rename_failed', text: METRIC_RENAME_FAILED });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <SheetFrame
      visible={metric !== null}
      dirty={dirty}
      onClose={close}
      title="Rename metric"
      testID="rename-metric"
      footer={<Button testID="rename-metric-save" title="Save name" onPress={() => void save()} busy={saving} />}
    >
      <TextField
        label="Name"
        testID="rename-metric-name"
        value={name}
        onChangeText={(v) => {
          setName(v);
          if (error) setError(null);
        }}
        maxLength={NAME_MAX}
        error={nameError(error)?.code}
        errorText={nameError(error)?.text}
        autoFocus
        selectTextOnFocus
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
      {error && !nameError(error) ? (
        <ErrorText testID="rename-metric-error" code={error.code}>
          {error.text}
        </ErrorText>
      ) : null}
    </SheetFrame>
  );
}

/** Change group… on the client's own metric (its ⋯ menu): the four groups, then Save group. */
export function ChangeMetricGroupSheet({
  metric,
  onClose,
  onChanged,
}: {
  /** The metric being moved, with the group it is in now; null hides the sheet. */
  metric: { id: string; name: string; group: MetricGroupId } | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { text } = useTheme();
  const [group, setGroup] = useState<MetricGroupId>('other');
  const [error, setError] = useState<ShownError | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!metric) return;
    setGroup(metric.group);
    setError(null);
  }, [metric]);

  const dirty = !saving && metric !== null && group !== metric.group;
  const close = () => closeAsking(dirty, onClose);

  async function save() {
    if (savingRef.current || !metric) return;
    if (group === metric.group) {
      onClose();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await setMyMetricGroup(metric.id, group);
      onChanged();
      onClose();
    } catch {
      setError({ code: 'measure_regroup_failed', text: METRIC_REGROUP_FAILED });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <SheetFrame
      visible={metric !== null}
      dirty={dirty}
      onClose={close}
      title="Change group"
      testID="metric-group"
      footer={<Button testID="metric-group-save" title="Save group" onPress={() => void save()} busy={saving} />}
    >
      <Text style={text('body')} numberOfLines={2}>
        {metric?.name}
      </Text>
      <GroupChoice
        value={group}
        onChange={(g) => {
          setGroup(g);
          if (error) setError(null);
        }}
        testID="metric-group"
      />
      {error ? (
        <ErrorText testID="metric-group-error" code={error.code}>
          {error.text}
        </ErrorText>
      ) : null}
    </SheetFrame>
  );
}

/** The Group chips (Add a metric, Change group…): Body / Fitness / Heart and sleep / Other, one selected. */
function GroupChoice({ value, onChange, testID }: { value: MetricGroupId; onChange: (g: MetricGroupId) => void; testID: string }) {
  const { text, space, radius, hairline } = useTheme();
  return (
    <View style={{ gap: space[2.5] }}>
      <Text style={text('sectionHeading')}>Group</Text>
      <View style={[styles.wrap, { gap: space[2] }]} accessibilityRole="radiogroup" accessibilityLabel="Group">
        {METRIC_GROUP_IDS.map((g) => {
          const on = g === value;
          return (
            <Pressable
              key={g}
              testID={`${testID}-${g}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(g)}
              style={({ pressed }) => [styles.chip, styles.kindChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5] }, on ? styles.chipOn : styles.chipOff, hairline(), pressed && styles.pressed]}
            >
              <Text style={[text('sectionHeading'), on && styles.onText]}>{METRIC_GROUP_LABELS[g]}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The page sheet all three use: title and × pinned at the top, the form scrolling, the main button pinned above the keyboard. */
function SheetFrame({
  visible,
  dirty,
  onClose,
  title,
  testID,
  footer,
  children,
}: {
  visible: boolean;
  dirty: boolean;
  onClose: () => void;
  title: string;
  testID: string;
  footer: ReactNode;
  children: ReactNode;
}) {
  const { text, space, sheetTitle } = useTheme();
  const keyboardPad = useKeyboardPad(visible);
  const header = useScrolledUnder();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty} onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={[styles.column, styles.flex, { paddingBottom: keyboardPad }]}>
          <SheetHeader scrolled={header.scrolled}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID={`${testID}-title`}>
              {title}
            </Text>
            <CloseButton testID={`${testID}-close`} onPress={onClose} />
          </SheetHeader>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: sheetFormTop, paddingBottom: space[4], gap: space[4.5] }}
            keyboardShouldPersistTaps="handled"
            {...header.scrollProps}
          >
            {children}
          </ScrollView>
          <View style={{ padding: space[4] }}>
            <Divider edge="top" />
            {footer}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { minHeight: tapTarget.min, justifyContent: 'center', borderWidth: borderWidth.secondaryButton },
  kindChip: { flexGrow: 1, alignItems: 'center' },
  chipOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  // The dark refresh: the 1 px secondary edge (chipOffEdge), as Community's filters.
  chipOff: { backgroundColor: palette.surface, borderColor: chipOffEdge },
  onText: { color: chipOnPageText },
  pressed: { opacity: pressedOpacity },
});
