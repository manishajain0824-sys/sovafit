import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { flagAddedBy, flagPins, flagTitle, openFlagAt, openFlagsNewestFirst, type BodyView, type MyFlag } from '@caltracker/shared';
import { BodyFigure } from '@/components/flags/body-figure';
import { FlagSheet, type FlagStart } from '@/components/flags/flag-sheet';
import { Segmented } from '@/components/progress/parts';
import { TextButton } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { useSession } from '@/lib/session';
import { useMyFlags } from '@/lib/use-progress-data';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { painterCardStyle } from '@/components/ui/painter-style';

const VIEWS = [
  { key: 'front', label: 'Front' },
  { key: 'back', label: 'Back' },
] as const;

/**
 * "Show us where" (Luis, Nov 2026): under a Yes to the form's pain question (shared whereItHurtsAfter), the body figure
 * from You › Injuries & limitations. A tap opens the same add sheet (side, Pain / Injury / Limitation, an optional
 * note), which saves a normal injury flag through save_my_client_flag, so the coach sees it on the client's body map.
 * Optional: Skip folds it away. Nothing goes into the form's answers; the written follow-ups stay as they are.
 */
export function WhereItHurts({ coachFirstName }: { coachFirstName: string | null }) {
  const { text, space, radius, scheme } = useTheme();
  const card = painterCardStyle('l1', scheme);
  const { workspace } = useSession();
  const [view, setView] = useState<BodyView>('front');
  const [sheet, setSheet] = useState<{ start: FlagStart; editing: MyFlag | null } | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const flags = useMyFlags(reload);
  const all = flags.data ?? [];
  const open = openFlagsNewestFirst(all);
  const coach = coachFirstName ?? 'your coach';

  if (skipped) {
    return (
      <View testID="where-skipped" style={[styles.card, card, { borderRadius: radius.card, padding: space[4], gap: space[1] }]}>
        <Text style={[text('body'), styles.muted]}>
          {open.length > 0
            ? `${open.length === 1 ? '1 spot' : `${open.length} spots`} on your body map for ${coach}. Change them any time under You › Injuries & limitations.`
            : 'You can add them any time under You › Injuries & limitations.'}
        </Text>
        <TextButton testID="where-show" title="Show us where" align="start" onPress={() => setSkipped(false)} />
      </View>
    );
  }

  return (
    <View testID="where-it-hurts" style={[styles.card, card, { borderRadius: radius.card, padding: space[4], gap: space[3] }]}>
      <View style={{ gap: space[1] }}>
        <Text style={text('sectionHeading')} accessibilityRole="header">
          Show us where
        </Text>
        <Text style={[text('body'), styles.muted]}>{`Tap the spot on the body. ${coachFirstName ?? 'Your coach'} sees it on your body map. Optional, and needs a connection.`}</Text>
      </View>
      <Segmented options={VIEWS} value={view} onChange={setView} label="Body side" testIDPrefix="where-view" />
      <View style={styles.centre}>
        <BodyFigure
          testID="where-figure"
          view={view}
          width={160}
          numbered
          pins={flagPins(open, view)}
          label={view === 'front' ? 'Front of body' : 'Back of body'}
          hint="Adds a flag where you tap, or opens the one already there"
          onTap={(hit) => {
            setStatus(null);
            if (!hit) return setSheet({ start: null, editing: null });
            // A spot already on the map opens that flag (or says so, for the coach's), never a second one.
            const there = openFlagAt(open, hit.id, hit.side);
            if (there?.addedByMe) return setSheet({ start: null, editing: there });
            if (there) return setStatus(`${flagTitle(there)} is already on your map (${flagAddedBy(there, coachFirstName)}).`);
            setSheet({ start: { region: hit.id, side: hit.side }, editing: null });
          }}
        />
      </View>
      {status ? (
        <Text style={text('body')} accessibilityLiveRegion="polite" testID="where-status">
          {status}
        </Text>
      ) : null}
      {open.length > 0 ? (
        <View style={[styles.wrap, { gap: space[2] }]} testID="where-flags">
          {open.map((f, i) => {
            // Every chip the same: 32 pt, one line (a long name ends in "…"), text centred; the client's own (tappable)
            // ones add a chevron and reach 44 pt through hitSlop.
            const chip = [styles.chip, { borderRadius: radius.pill, paddingHorizontal: space[2.5], gap: space[1] }];
            const words = (
              <Text style={[text('caption'), styles.chipText]} numberOfLines={1} ellipsizeMode="tail">
                {`${i + 1}. ${flagTitle(f)}`}
              </Text>
            );
            return f.addedByMe ? (
              <Pressable
                key={f.id}
                testID={`where-flag-${f.id}`}
                accessibilityRole="button"
                accessibilityHint="Opens it to change, heal or delete"
                onPress={() => {
                  setStatus(null);
                  setSheet({ start: null, editing: f });
                }}
                hitSlop={6}
                style={({ pressed }) => [...chip, pressed && { opacity: pressedOpacity }]}
              >
                {words}
                <ChevronIcon direction="right" size={14} />
              </Pressable>
            ) : (
              <View key={f.id} style={chip}>
                {words}
              </View>
            );
          })}
        </View>
      ) : null}
      <TextButton testID="where-skip" title={open.length > 0 ? 'Done' : 'Skip'} align="start" onPress={() => setSkipped(true)} />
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
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.card },
  muted: { color: palette.text2 },
  centre: { alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  // A hairline edge: the fill alone is faint against the card in dark mode.
  chip: {
    height: 32,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.fill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  chipText: { color: palette.text, flexShrink: 1 },
});
