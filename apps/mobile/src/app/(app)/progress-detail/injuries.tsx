import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import {
  flagAddedBy,
  flagPins,
  openFlagAt,
  flagTitle,
  formatPlainDayMonth,
  openFlagsNewestFirst,
  resolvedFlags,
  type BodyView,
  type MyFlag,
} from '@caltracker/shared';
import { BodyFigure } from '@/components/flags/body-figure';
import { FlagSheet, type FlagStart } from '@/components/flags/flag-sheet';
import { LoadState, SectionHeader, Segmented } from '@/components/progress/parts';
import { Card, Screen } from '@/components/ui';
import { listCardStyle, pinBadgeStyle } from '@/components/ui/painter-body';
import { ladderText, sectionLabelSpacing } from '@/components/ui/painter-style';
import { ChevronIcon } from '@/components/ui/icons';
import { Divider } from '@/components/ui/divider';
import { useSession } from '@/lib/session';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useMyFlags, usePullRefresh } from '@/lib/use-progress-data';
import { contentMaxWidth, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const VIEWS = [
  { key: 'front', label: 'Front' },
  { key: 'back', label: 'Back' },
] as const;

/**
 * Injuries & limitations (You tab mockup, screen 2): Front / Back, the big figure with numbered pins, "Tap where it
 * hurts to add one", the current flags (area · type, since, who added it, the client's own note) and a collapsed
 * "Healed (n)". The client's own flags open the edit sheet; the coach's are read-only. Opened with ?add=1 ("+ Add"
 * on the card), the add sheet comes up at once with the list of body parts.
 */
export default function InjuriesScreen() {
  const { text, space, radius, scheme } = useTheme();
  const pin = pinBadgeStyle(scheme);
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ add?: string }>();
  const { workspace } = useSession();
  const coach = useCoachProfile();
  const coachFirstName = coach?.name.split(' ')[0] ?? null;
  const pull = usePullRefresh();
  const [reload, setReload] = useState(0);
  const flags = useMyFlags(pull.refreshKey + reload);
  const [view, setView] = useState<BodyView>('front');
  const [sheet, setSheet] = useState<{ start: FlagStart; editing: MyFlag | null } | null>(null);
  const [showHealed, setShowHealed] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (params.add === '1' && !opened.current) {
      opened.current = true;
      setSheet({ start: null, editing: null });
    }
  }, [params.add]);

  const all = flags.data ?? [];
  const open = openFlagsNewestFirst(all);
  const healed = resolvedFlags(all);
  // As big as fits: up to 220 pt, a bit over half a phone's width.
  const figureWidth = Math.min(220, Math.round(Math.min(width, contentMaxWidth) * 0.55));

  const row = (f: MyFlag, n: number | null) => {
    const since = `Since ${formatPlainDayMonth(f.since)}`;
    const healedOn = f.resolvedOn ? ` · healed ${formatPlainDayMonth(f.resolvedOn)}` : '';
    const sub = `${since}${healedOn} · ${flagAddedBy(f, coachFirstName)}`;
    const note = f.clientNote.trim();
    const body = (
      <>
        {n !== null ? (
          <View style={pin.box}>
            <Text style={[text('caption'), pin.text]}>{n}</Text>
          </View>
        ) : null}
        <View style={styles.flex}>
          <Text style={text('sectionHeading')}>{flagTitle(f)}</Text>
          <Text style={[text('caption'), styles.muted]}>{sub}</Text>
          {note ? <Text style={[text('body'), styles.muted]}>{`“${note}”`}</Text> : null}
        </View>
        {f.addedByMe ? <ChevronIcon direction="right" size={18} /> : null}
      </>
    );
    const label = `${n !== null ? `${n}. ` : ''}${flagTitle(f)}. ${sub}.${note ? ` Your note: ${note}` : ''}`;
    const style = [styles.row, { paddingVertical: space[3], gap: space[3] }];
    return f.addedByMe ? (
      <Pressable
        key={f.id}
        testID={`flag-row-${f.id}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens it to change, heal or delete"
        onPress={() => {
          setStatus(null);
          setSheet({ start: null, editing: f });
        }}
        style={({ pressed }) => [...style, pressed && { opacity: pressedOpacity }]}
      >
        {body}
      </Pressable>
    ) : (
      <View key={f.id} testID={`flag-row-${f.id}`} accessible accessibilityLabel={`${label} Only ${coachFirstName ?? 'your coach'} can change it.`} style={style}>
        {body}
      </View>
    );
  };

  return (
    <Screen refreshing={pull.refreshing} onRefresh={pull.onRefresh}>
      <View style={{ gap: space[3.5] }}>
        <SectionHeader title="Injuries & limitations" backLabel="Back to You" backTestID="injuries-back" />
        <Segmented options={VIEWS} value={view} onChange={setView} label="Body side" testIDPrefix="injuries-view" />
        <Card variant="hero" testID="injuries-figure-card" style={styles.centre}>
          <BodyFigure
            testID="injuries-figure"
            view={view}
            width={figureWidth}
            numbered
            pins={flagPins(open, view)}
            label={view === 'front' ? 'Front of body' : 'Back of body'}
            hint="Adds an injury where you tap"
            onTap={(hit) => {
              setStatus(null);
              // A spot already on the map opens that flag (or says so, for the coach's), never a second one.
              const there = hit ? openFlagAt(open, hit.id, hit.side) : null;
              if (there?.addedByMe) return setSheet({ start: null, editing: there });
              if (there) return setStatus(`${flagTitle(there)} is already on your map (${flagAddedBy(there, coachFirstName)}).`);
              setSheet({ start: hit ? { region: hit.id, side: hit.side } : null, editing: null });
            }}
          />
          <Text style={[text('body'), styles.muted, styles.centreText]}>Tap where it hurts to add one</Text>
        </Card>
        {status ? (
          <Text style={[text('body'), styles.centreText]} accessibilityLiveRegion="polite" testID="injuries-status">
            {status}
          </Text>
        ) : null}
        <LoadState status={flags.status} hasData={flags.data !== null} onRetry={pull.onRefresh} busy={pull.refreshing} />
        {flags.data ? (
          <View>
            <Text style={[ladderText('sectionLabel', scheme), sectionLabelSpacing]} accessibilityRole="header">
              Current
            </Text>
            <Card variant="l1" testID="injuries-current-card" style={listCardStyle}>
              {open.length === 0 ? (
                <Text style={[text('body'), styles.muted, { paddingVertical: space[3] }]} testID="injuries-empty">
                  Nothing flagged right now.
                </Text>
              ) : (
                open.map((f, i) => (
                  <View key={f.id}>
                    {i > 0 ? <Divider edge="top" /> : null}
                    {row(f, i + 1)}
                  </View>
                ))
              )}
            </Card>
            {healed.length > 0 ? (
              <View style={{ marginTop: space[2] }}>
                <Pressable
                  testID="injuries-healed-toggle"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showHealed }}
                  onPress={() => setShowHealed((s) => !s)}
                  style={({ pressed }) => [styles.toggle, { gap: space[1], borderRadius: radius.input }, pressed && { opacity: pressedOpacity }]}
                >
                  <Text style={[text('sectionHeading'), styles.muted]}>{`Healed (${healed.length})`}</Text>
                  <ChevronIcon direction={showHealed ? 'up' : 'down'} size={16} />
                </Pressable>
                {showHealed
                  ? healed.map((f, i) => (
                      <View key={f.id}>
                        {i > 0 ? <Divider edge="top" /> : null}
                        {row(f, null)}
                      </View>
                    ))
                  : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <FlagSheet
        visible={sheet !== null}
        workspaceId={workspace?.workspaceId ?? null}
        coachFirstName={coachFirstName}
        start={sheet?.start ?? null}
        editing={sheet?.editing ?? null}
        existing={all}
        onClose={() => setSheet(null)}
        onSaved={(message) => {
          setStatus(message);
          setReload((n) => n + 1);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  muted: { color: palette.text2 },
  centre: { alignItems: 'center', gap: 8 },
  centreText: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 56 },
  toggle: { flexDirection: 'row', alignItems: 'center', minHeight: tapTarget.min, alignSelf: 'flex-start' },
});
