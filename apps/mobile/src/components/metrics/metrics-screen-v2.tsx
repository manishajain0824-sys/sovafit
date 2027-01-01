import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { METRIC_RANGES, METRIC_RANGE_LABELS, ageOn, clientMetricItems, customMetricGroups, formatMetricValue, formatShortDate, groupMetrics, groupThousands, localToday, metricTrendLine, typicalSexOf, type MetricEntry, type MetricGroupId, type MetricRange, type MetricTileKey, type TypicalSex, shownClientMetrics } from '@caltracker/shared';
import { MoreIcon } from '@/components/food/icons';
import { AddMetricSheet, ChangeMetricGroupSheet, RenameMetricSheet } from '@/components/metrics/add-metric-sheet';
import { AppleHealthConnect } from '@/components/metrics/apple-health-connect';
import { useDeleteOwnMetric } from '@/components/metrics/delete-own-metric';
import { InBodyScanSheet } from '@/components/metrics/inbody-scan-sheet';
import { LogMetricSheet } from '@/components/metrics/log-metric-sheet';
import { MetricGroupHeader } from '@/components/metrics/metric-group-header';
import { MetricTrend, MetricTypical } from '@/components/metrics/metric-meaning';
import { HeartTile, LinkRow, Sparkline } from '@/components/metrics/parts';
import { LineChart } from '@/components/charts/line-chart';
import { Badge } from '@/components/ui/badge';
import { MenuSheet, type MenuAnchor } from '@/components/ui/menu-sheet';
import { LoadState, SectionHeader, Segmented } from '@/components/progress/parts';
import { Button, Card, Screen, TextButton } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { listCardStyle } from '@/components/ui/painter-body';
import { ladderText, pillStyle, sectionLabelSpacing } from '@/components/ui/painter-style';
import { CloseButton } from '@/components/ui/nav-buttons';
import { appleHealthStatus, type AppleHealthMetric } from '@/lib/apple-health-logic';
import { useAppleHealth, useAppleHealthDataChanged } from '@/lib/apple-health-sync';
import { HEALTH } from '@/lib/health-source';
import { PRINTOUT_FAILED, printoutUrl } from '@/lib/body-api';
import { latestScan, scanAddedBy } from '@/lib/inbody-scan-logic';
import { METRIC_DELETE_FAILED, deleteMyMetric } from '@/lib/metrics-api';
import { metricGroupsKey, parseCollapsed, toggleCollapsed } from '@/lib/metric-groups-state';
import { useMyBirthDate } from '@/lib/birth-date-api';
import { useMySex } from '@/lib/profile-sex-api';
import { METRIC_OWNER_LINE, clientCanDelete, clientEditKind, earlierEntries, logChoices, metricChart, metricHistory, metricLoggable, metricRowsOf, metricSourceLabel, pendingLogStep, type MetricRow, type PendingLog } from '@/lib/metrics-view';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useBody, useMetricsBundle, usePullRefresh } from '@/lib/use-progress-data';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The list under an opened metric starts collapsed to this many, with "Show all N" (owner, 8 Dec). */
const HISTORY_SHOWN = 3;

/** How long iOS takes to slide a sheet away; another sheet can only open after that. */
const SHEET_GONE_MS = 450;

/** The custom metric's id in custom_metrics, from its tile key ("custom:<id>"). */
const customId = (key: MetricTileKey) => key.slice('custom:'.length);

/**
 * Metrics (approved "Client app · Metrics" board): "+ Log", Connect Apple Health (or its status once connected), the
 * range, one row per metric (latest value in the client's units, a trend line, the change over the range and where the
 * latest came from), the custom metrics shown (the coach's, and the client's own with "Added by you"), "+ Add metric",
 * the latest InBody scan (the coach's or the client's own) with its printout, and "+ InBody scan": the coach's scan form,
 * for the client to type in their printout. Tapping a row opens its entries: the client changes or deletes
 * only what they typed in, deletes their Apple Health imports, and renames or deletes a metric they made (⋯). Customize
 * sets their own order and hidden metrics.
 */
export function MetricsScreenV2() {
  const { text, space, scheme } = useTheme();
  const logPill = pillStyle('action', scheme);
  const router = useRouter();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const units = useUnits();
  const coach = useCoachProfile();
  const coachFirst = coach?.name.split(' ')[0] ?? null;
  const pull = usePullRefresh();
  const [savedKey, setSavedKey] = useState(0);
  const reload = useCallback(() => setSavedKey((k) => k + 1), []);
  useAppleHealthDataChanged(reload);
  const metrics = useMetricsBundle(pull.refreshKey + savedKey);
  const body = useBody(pull.refreshKey + savedKey);
  const health = useAppleHealth();
  const [range, setRange] = useState<MetricRange>('3m');
  const [open, setOpen] = useState<MetricTileKey | null>(null);
  const [sheet, setSheet] = useState<{ key: MetricTileKey; editing: MetricEntry<MetricTileKey> | null } | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  // A metric just added: its log sheet opens once it is on screen and the Add sheet has gone.
  const [logNext, setLogNext] = useState<PendingLog | null>(null);
  const [menu, setMenu] = useState<{ row: MetricRow; anchor: MenuAnchor | null } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [regrouping, setRegrouping] = useState<{ id: string; name: string; group: MetricGroupId } | null>(null);
  const today = localToday();
  const entries = metrics.data?.entries ?? null;
  // "Typical for your age" (resting heart rate, VO2 max, body fat): undefined while the date of birth loads.
  const dob = useMyBirthDate(userId);
  const age = dob === undefined ? undefined : dob === null ? null : ageOn(dob, today);
  // Only the matching line when Female or Male is set (Profile › Sex); both lines otherwise.
  const sex = typicalSexOf(useMySex(userId));
  const deleting = useDeleteOwnMetric(reload);
  // The client's own order and hidden metrics (Customize), the coach's required ones always shown.
  const shownDefs = useMemo(
    () => (metrics.data ? shownClientMetrics(clientMetricItems(metrics.data.layout, metrics.data.customs, metrics.data.prefs)).filter((d) => d.key !== deleting.hiddenKey) : []),
    [metrics.data, deleting.hiddenKey],
  );
  // Back from Customize: read again, so its changes show.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload();
      focused.current = true;
    }, [reload]),
  );

  const rows = useMemo(
    () => (entries && units ? metricRowsOf(shownDefs, entries, range, units, today, coachFirst) : null),
    [entries, units, range, today, coachFirst, shownDefs],
  );
  const choices = useMemo(() => (rows ? logChoices(rows) : []), [rows]);
  // A custom metric shows under the group it was put in (Add a metric, Change group…); built-in ones keep theirs.
  const chosenGroups = useMemo(() => customMetricGroups(metrics.data?.customs ?? []), [metrics.data]);
  const groups = useMemo(() => (rows ? groupMetrics(rows, (r) => r.key, chosenGroups) : []), [rows, chosenGroups]);
  // Folded groups, remembered on this phone per user (corrupt data reads as all open).
  const [collapsed, setCollapsed] = useState<MetricGroupId[]>([]);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    AsyncStorage.getItem(metricGroupsKey(userId))
      .then((raw) => live && setCollapsed(parseCollapsed(raw)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [userId]);
  const toggleGroup = useCallback(
    (id: MetricGroupId) => {
      setCollapsed((prev) => {
        const next = toggleCollapsed(prev, id);
        if (userId) AsyncStorage.setItem(metricGroupsKey(userId), JSON.stringify(next)).catch(() => undefined);
        return next;
      });
    },
    [userId],
  );

  useEffect(() => {
    if (!logNext) return;
    const step = pendingLogStep(logNext, {
      onScreen: choices.some((c) => c.key === logNext.key),
      sheetOpen: addOpen,
      reloading: metrics.refreshing,
    });
    if (step === 'reload-seen') setLogNext({ ...logNext, reloadSeen: true });
    if (step === 'drop') setLogNext(null);
    if (step !== 'open') return;
    const t = setTimeout(() => {
      setSheet({ key: logNext.key, editing: null });
      setLogNext(null);
    }, SHEET_GONE_MS);
    return () => clearTimeout(t);
  }, [logNext, addOpen, choices, metrics.refreshing]);

  // The newest scan, the coach's or the client's own (from the body tables, which hold the printout).
  const lastScan = useMemo(() => (body.data ? latestScan(body.data.scans) : null), [body.data]);

  async function openPrintout(path: string) {
    try {
      await Linking.openURL(await printoutUrl(path));
    } catch {
      Alert.alert(PRINTOUT_FAILED);
    }
  }

  async function connect(types: Record<AppleHealthMetric, boolean>) {
    await health.connect(types);
    setConnectOpen(false);
  }

  const healthOn = health.state?.enabled === true;

  /** Delete… on a metric of the client's own: it and its entries go, after a confirm, with Undo. */
  function confirmDelete(row: MetricRow) {
    deleting.ask({ key: row.key, label: row.label }, (entries ?? []).filter((e) => e.metricKey === row.key).length);
  }

  /** An Apple Health value of the client's: deleted here (it can't be changed; a re-sync would undo that). */
  function confirmDeleteEntry(e: MetricEntry<MetricTileKey>) {
    Alert.alert(`Delete the entry from ${formatShortDate(e.measuredOn, today)}?`, 'This removes it from your Metrics.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete entry',
        style: 'destructive',
        onPress: () => {
          void deleteMyMetric(e.id)
            .then(reload)
            .catch(() => Alert.alert(METRIC_DELETE_FAILED));
        },
      },
    ]);
  }

  return (
    <Screen refreshing={pull.refreshing} onRefresh={pull.onRefresh} footer={deleting.toast}>
      <View style={{ gap: space[3.5] }}>
        <SectionHeader
          title="Metrics"
          offline={metrics.status === 'offline' && entries !== null}
          right={
            <View style={[styles.headerActions, { gap: space[3] }]}>
            <TextButton testID="metric-customize-top" title="Customize" onPress={() => router.push('/progress-detail/metrics-customize')} />
            <Pressable
              testID="metric-log-open"
              accessibilityRole="button"
              accessibilityLabel="Log a metric"
              onPress={() => setSheet({ key: 'weight_kg', editing: null })}
              hitSlop={logPill.hitSlop}
              style={({ pressed }) => [logPill.box, pressed && styles.pressed]}
            >
              <Text style={logPill.text}>+ Log</Text>
            </Pressable>
            </View>
          }
        />

        {health.available && health.state ? (
          <Text style={[ladderText('sectionLabel', scheme), sectionLabelSpacing]} accessibilityRole="header">
            Connections
          </Text>
        ) : null}
        {health.available && health.state ? (
          healthOn ? (
            <LinkRow
              testID="apple-health-row"
              icon={<HeartTile />}
              title={`${HEALTH.name} connected`}
              sub={health.state.sawData || health.state.lastSyncAt === null ? appleHealthStatus(health.state, new Date()) : 'No readings found yet'}
              onPress={() => router.push('/apple-health')}
            />
          ) : (
            <LinkRow
              testID="apple-health-row"
              icon={<HeartTile />}
              title={`Connect ${HEALTH.name}`}
              sub="Auto-fill weight and more"
              onPress={() => setConnectOpen(true)}
            />
          )
        ) : null}

        <LoadState status={metrics.status} hasData={entries !== null} onRetry={pull.onRefresh} busy={pull.refreshing} />

        {rows ? (
          <>
            <Segmented
              label="Time range"
              testIDPrefix="range"
              options={METRIC_RANGES.map((r) => ({ key: r, label: METRIC_RANGE_LABELS[r] }))}
              value={range}
              onChange={setRange}
            />
            {groups.map((g) => {
              const isOpen = !collapsed.includes(g.id);
              return (
                <View key={g.id} testID={`metric-group-section-${g.id}`}>
                  <MetricGroupHeader id={g.id} title={g.title} count={g.count} expanded={isOpen} onToggle={() => toggleGroup(g.id)} />
                  {isOpen ? (
                    /* Painter: the metric rows sit in one card per group; the first group is the screen's hero (rule 27). */
                    <Card variant={g.id === groups[0]?.id ? 'hero' : 'l1'} style={listCardStyle} testID={`metric-group-card-${g.id}`}>
                      {g.items.map((r) => (
                      <MetricRowView
                        key={r.key}
                        row={r}
                        expanded={open === r.key}
                        onToggle={() => {
                          // A metric of the client's own always opens (its ⋯ is there), even before its first value.
                          if (r.latest || r.owner === 'you') setOpen((k) => (k === r.key ? null : r.key));
                          else setSheet({ key: r.key, editing: null });
                        }}
                        history={open === r.key && entries ? (metricLoggable(r.def) ? earlierEntries(entries, r.key, r.latest) : metricHistory(entries, r.key)) : []}
                        onEdit={(e) => setSheet({ key: e.metricKey, editing: e })}
                        onDelete={confirmDeleteEntry}
                        onLog={() => setSheet({ key: r.key, editing: null })}
                        onMore={(anchor) => setMenu({ row: r, anchor })}
                        coachFirst={coachFirst}
                        today={today}
                        range={range}
                        trend={open === r.key && entries && units ? metricTrendLine(entries, r.def, units, today, (d) => formatShortDate(d, today), new Date().getHours()) : null}
                        age={age}
                        sex={sex}
                      />
                    ))}
                    </Card>
                  ) : null}
                </View>
              );
            })}
            {userId && workspace && units ? (
              <Button testID="metric-add-open" variant="secondary" title="+ Add metric" onPress={() => setAddOpen(true)} />
            ) : null}
            <TextButton testID="metric-customize-open" title="Customize" onPress={() => router.push('/progress-detail/metrics-customize')} />
          </>
        ) : null}

        {/* The InBody scan: the latest one (whoever added it) and the way to add one (owner, 5 Dec: "very hard to find"). */}
        <Text style={[ladderText('sectionLabel', scheme), sectionLabelSpacing]} accessibilityRole="header">
          Body scans
        </Text>
        <Card variant="l1" style={[styles.row, styles.wrap, { gap: space[3] }]} testID="last-scan">
          <View style={styles.flex}>
            <Text style={text('sectionHeading')}>{lastScan ? 'Latest InBody scan' : 'InBody scan'}</Text>
            <Text style={text('caption')} testID="last-scan-meta">
              {lastScan ? `${formatShortDate(lastScan.measuredOn, today)} · ${scanAddedBy(lastScan, coachFirst)}` : 'Type in the numbers from your printout.'}
            </Text>
          </View>
          {lastScan?.attachmentPath ? (
            <Pressable
              testID="view-printout"
              accessibilityRole="button"
              accessibilityLabel={`View printout from ${formatShortDate(lastScan.measuredOn, today)}`}
              onPress={() => void openPrintout(lastScan.attachmentPath!)}
              hitSlop={logPill.hitSlop}
              style={({ pressed }) => [logPill.box, pressed && styles.pressed]}
            >
              <Text style={logPill.text}>View printout</Text>
            </Pressable>
          ) : null}
        </Card>
        {workspace && units ? (
          <Button testID="scan-add-open" variant="secondary" title="+ InBody scan" onPress={() => setScanOpen(true)} />
        ) : null}
      </View>

      <InBodyScanSheet visible={scanOpen} task={null} onClose={() => setScanOpen(false)} onSaved={reload} />

      <LogMetricSheet
        visible={sheet !== null}
        workspaceId={workspace?.workspaceId ?? null}
        units={units}
        entries={entries ?? []}
        choices={choices}
        coachFirstName={coachFirst}
        initialKey={sheet?.key ?? 'weight_kg'}
        editing={sheet?.editing ?? null}
        onClose={() => setSheet(null)}
        onSaved={reload}
        onInBodyScan={() => {
          // One sheet at a time: the scan form opens once this one has slid away.
          setSheet(null);
          setTimeout(() => setScanOpen(true), SHEET_GONE_MS);
        }}
      />

      {userId && workspace && units ? (
        <AddMetricSheet
          visible={addOpen}
          workspaceId={workspace.workspaceId}
          userId={userId}
          units={units}
          customs={metrics.data?.customs ?? []}
          onClose={() => setAddOpen(false)}
          onAdded={(key) => {
            setAddOpen(false);
            setLogNext({ key, reloadSeen: false });
            setOpen(key);
            reload();
          }}
        />
      ) : null}

      <RenameMetricSheet metric={renaming} customs={metrics.data?.customs ?? []} onClose={() => setRenaming(null)} onRenamed={reload} />
      <ChangeMetricGroupSheet metric={regrouping} onClose={() => setRegrouping(null)} onChanged={reload} />

      <MenuSheet
        title={menu ? menu.row.label : null}
        anchor={menu?.anchor ?? null}
        onClose={() => setMenu(null)}
        cancelTestID="metric-menu-cancel"
        items={
          menu
            ? [
                { label: 'Rename…', icon: 'pencil', testID: 'metric-menu-rename', onPress: () => setRenaming({ id: customId(menu.row.key), name: menu.row.label }) },
                {
                  label: 'Change group…',
                  icon: 'swap',
                  testID: 'metric-menu-group',
                  onPress: () => setRegrouping({ id: customId(menu.row.key), name: menu.row.label, group: chosenGroups[menu.row.key] ?? 'other' }),
                },
                { label: 'Delete…', icon: 'bin', testID: 'metric-menu-delete', destructive: true, onPress: () => confirmDelete(menu.row) },
              ]
            : []
        }
      />

      <Modal visible={connectOpen} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={() => setConnectOpen(false)}>
        <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
          <ScrollView contentContainerStyle={[styles.column, { padding: space[4], gap: space[2] }]}>
            <View style={styles.end}>
              <CloseButton testID="health-close" onPress={() => setConnectOpen(false)} />
            </View>
            <AppleHealthConnect coachFirstName={coachFirst} initial={health.state?.types} onContinue={connect} />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}

function MetricRowView({
  row,
  expanded,
  onToggle,
  history,
  onEdit,
  onDelete,
  onLog,
  onMore,
  coachFirst,
  today,
  range,
  trend,
  age,
  sex,
}: {
  row: MetricRow;
  expanded: boolean;
  onToggle: () => void;
  history: MetricEntry<MetricTileKey>[];
  onEdit: (e: MetricEntry<MetricTileKey>) => void;
  onDelete: (e: MetricEntry<MetricTileKey>) => void;
  onLog: () => void;
  /** Opens the ⋯ menu, beside the ⋯ on an iPad. */
  onMore: (anchor: MenuAnchor | null) => void;
  coachFirst: string | null;
  today: string;
  range: MetricRange;
  /** "Your trend", worked out from the client's own entries (only for the opened row). */
  trend: string | null;
  /** The client's age for "Typical for your age": undefined while loading, null with no date of birth. */
  age: number | null | undefined;
  sex: TypicalSex | null;
}) {
  const { text, space } = useTheme();
  const moreRef = useRef<ComponentRef<typeof View>>(null);
  const units = useUnits();
  const [all, setAll] = useState(false);
  const shown = all ? history : history.slice(0, HISTORY_SHOWN);
  const chart = useMemo(() => (expanded && units ? metricChart(row, range, units, today) : null), [expanded, row, range, units, today]);
  const opens = row.latest !== null || row.owner === 'you';
  const said = row.latest
    ? `${row.label}${row.chip ? `, ${row.chip}` : ''}: ${row.value} ${row.unit}, ${row.meta}${row.change ? `, change ${row.change}` : ''}`
    : `${row.label}${row.chip ? `, ${row.chip}` : ''}: not logged yet${opens ? '' : '. Log it'}`;
  // Apple Health only (steps, sleep ...): no "+ Log" (the database refuses a typed value) and no "Your latest entry"
  // line; the list holds every entry, the latest too, so each can still be deleted.
  const loggable = metricLoggable(row.def);
  const latestAction = loggable && row.latest ? entryAction(row.latest) : null;
  return (
    <View>
      <Divider edge="bottom" />
      <Pressable
        testID={`metric-row-${row.key}`}
        accessibilityRole="button"
        accessibilityLabel={said}
        accessibilityState={opens ? { expanded } : undefined}
        onPress={onToggle}
        style={({ pressed }) => [styles.row, styles.metricRow, { gap: space[3], paddingVertical: space[3.5] }, pressed && styles.pressed]}
      >
        <View style={[styles.flex, { gap: 2 }]}>
          <View style={[styles.row, styles.wrap, { gap: space[2] }]}>
            <Text style={[text('sectionHeading'), styles.muted, styles.label]}>{row.label}</Text>
            {row.chip ? <Badge label={row.chip} tone="blue" testID={`metric-chip-label-${row.key}`} /> : null}
          </View>
          {row.latest ? (
            <>
              <View style={[styles.baseline, { gap: space[1] }]}>
                <Text style={text('bigNumber')} testID={`metric-value-${row.key}`}>
                  {row.value}
                </Text>
                <Text style={[text('sectionHeading'), styles.muted]}>{row.unit}</Text>
              </View>
              <Text style={text('caption')} testID={`metric-meta-${row.key}`}>
                {row.meta}
              </Text>
            </>
          ) : (
            <Text style={[text('body'), styles.muted]} testID={`metric-meta-${row.key}`}>
              {row.meta}
            </Text>
          )}
        </View>
        <View style={[styles.right, { gap: space[1] }]}>
          {row.latest ? <Sparkline points={row.points} /> : null}
          <Text style={text('sectionHeading')} testID={`metric-change-${row.key}`}>
            {row.latest ? (row.change ?? '') : opens ? '' : '+ Log'}
          </Text>
        </View>
      </Pressable>
      {expanded && units ? (
        <View style={{ paddingBottom: space[3], gap: space[1] }} testID={`metric-history-${row.key}`}>
          <MetricTrend line={trend} testID={`metric-trend-${row.key}`} />
          {chart ? (
            <LineChart
              testID={`metric-chart-${row.key}`}
              resetKey={`${row.key}-${range}`}
              points={chart.points}
              xDomain={chart.xDomain}
              title={chart.summary}
              yLabel={chart.yLabel}
              yTick={chart.yTick}
              variant={chart.variant}
              xLabel={chart.xLabel}
              bubbleShown
            />
          ) : null}
          <MetricTypical def={row.def} age={age} sex={sex} />
          {row.owner ? (
            <View style={[styles.row, styles.entry, { gap: space[2.5] }]}>
              <Text style={[text('caption'), styles.flex]} testID={`metric-owner-${row.key}`}>
                {METRIC_OWNER_LINE[row.owner]}
              </Text>
              {row.owner === 'you' ? (
                <Pressable
                  testID={`metric-more-${row.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`More for ${row.label}`}
                  ref={moreRef}
                  onPress={() => {
                    const dots = moreRef.current;
                    if (!dots) return onMore(null);
                    dots.measureInWindow((x, y, width, height) => onMore({ x, y, width, height }));
                  }}
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                  <MoreIcon />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {/* Always offer a new value here, also when the latest one is the coach's (locked) or Apple Health's (owner, 3 Dec). */}
          {loggable ? <TextButton testID={`metric-log-${row.key}`} title={`+ Log ${row.label}`} align="start" onPress={onLog} /> : null}
          {/* The latest reading is the row above; only its action shows here. */}
          {row.latest && latestAction ? (
            <View style={[styles.row, styles.entry, { gap: space[2.5] }]}>
              <Text style={[text('caption'), styles.flex]}>Your latest entry</Text>
              <EntryAction entry={row.latest} kind={latestAction} label={`your latest ${row.label}`} onEdit={onEdit} onDelete={onDelete} />
            </View>
          ) : null}
          {history.length > 0 ? <Text style={[text('caption'), styles.muted]}>{loggable ? 'Earlier' : 'Entries'}</Text> : null}
          {loggable && row.latest && history.length === 0 && !latestAction ? <Text style={text('caption')}>No earlier entries.</Text> : null}
          {shown.map((e) => {
            const action = entryAction(e);
            const when = e.measuredOn === today ? (row.partialToday ? 'Today so far' : 'Today') : formatShortDate(e.measuredOn, today);
            return (
              <View key={`${e.origin}-${e.id}-${e.metricKey}`} style={[styles.row, styles.entry, { gap: space[2.5] }]} testID={`metric-entry-${e.id}`}>
                <View style={styles.flex}>
                  <Text style={text('sectionHeading')}>{formatMetricValue(row.def, e.value, units)}</Text>
                  <Text style={text('caption')}>{`${when} · ${metricSourceLabel(e, coachFirst)}`}</Text>
                </View>
                {action ? <EntryAction entry={e} kind={action} label={`${row.label} from ${when}`} onEdit={onEdit} onDelete={onDelete} /> : null}
              </View>
            );
          })}
          {history.length > HISTORY_SHOWN ? (
            <TextButton
              testID={`metric-show-all-${row.key}`}
              title={all ? 'Show less' : `Show all ${groupThousands(String(history.length))}`}
              onPress={() => setAll((v) => !v)}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * What the client may do with one value: Edit (and delete it in the sheet) what they typed in; Delete only for their
 * Apple Health imports (a re-sync would overwrite a change); nothing for the coach's values or scans.
 */
function entryAction(e: MetricEntry<MetricTileKey>): 'edit' | 'delete' | null {
  if (clientEditKind(e)) return 'edit';
  return clientCanDelete(e) ? 'delete' : null;
}

function EntryAction({
  entry,
  kind,
  label,
  onEdit,
  onDelete,
}: {
  entry: MetricEntry<MetricTileKey>;
  kind: 'edit' | 'delete';
  label: string;
  onEdit: (e: MetricEntry<MetricTileKey>) => void;
  onDelete: (e: MetricEntry<MetricTileKey>) => void;
}) {
  const { text } = useTheme();
  const edit = kind === 'edit';
  return (
    <Pressable
      testID={`metric-${kind}-${entry.id}`}
      accessibilityRole="button"
      accessibilityLabel={edit ? `Change or delete ${label}` : `Delete ${label}`}
      onPress={() => (edit ? onEdit(entry) : onDelete(entry))}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Text style={[text('body'), styles.underline, !edit && styles.danger]}>{edit ? 'Edit' : 'Delete'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  baseline: { flexDirection: 'row', alignItems: 'baseline' },
  metricRow: { minHeight: 76 },
  right: { alignItems: 'flex-end' },
  muted: { color: palette.text2 },
  wrap: { flexWrap: 'wrap' },
  label: { flexShrink: 1 },
  danger: { color: palette.danger },
  entry: { minHeight: tapTarget.min },
  action: { minHeight: tapTarget.min, minWidth: tapTarget.min, justifyContent: 'center', alignItems: 'flex-end' },
  underline: { textDecorationLine: 'underline' },
  outline: { minHeight: tapTarget.min, justifyContent: 'center', borderWidth: borderWidth.secondaryButton, borderColor: palette.line },
  pressed: { opacity: pressedOpacity },
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  end: { alignItems: 'flex-end' },
});
