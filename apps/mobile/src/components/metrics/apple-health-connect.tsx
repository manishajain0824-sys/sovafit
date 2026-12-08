import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { METRIC_CATALOGUE } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { defaultAppleHealthState, type AppleHealthMetric } from '@/lib/apple-health-logic';
import { HEALTH, useHealthStatus } from '@/lib/health-source';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { HeartTile, SwitchRow } from './parts';
import { Divider } from '@/components/ui/divider';

/**
 * "Connect Apple Health" (approved Connect Apple Health board, trimmed on LT6): what it does, a switch per metric
 * (muscle mass comes from InBody scans only), the privacy line, and Continue, which shows the iOS prompt for only the
 * switched-on metrics. Nothing is asked before Continue is tapped. On Android the same screen connects Health Connect
 * (HEALTH, health-source.ts): its metrics (no waist), its words, and "Get Health Connect" when it must be installed
 * or updated first (Android 9–13).
 */
export function AppleHealthConnect({
  coachFirstName,
  initial,
  onContinue,
}: {
  coachFirstName: string | null;
  initial?: Record<AppleHealthMetric, boolean>;
  onContinue: (types: Record<AppleHealthMetric, boolean>) => Promise<void>;
}) {
  const { text, space } = useTheme();
  const [types, setTypes] = useState(() => HEALTH.supported(initial ?? defaultAppleHealthState().types));
  const status = useHealthStatus();
  const needsInstall = status === 'install' && HEALTH.installUrl !== null;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const none = HEALTH.metrics.every((m) => !types[m]);

  async function go() {
    if (busy || none) return;
    setBusy(true);
    setFailed(false);
    try {
      await onContinue(types);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space[4] }}>
      <View style={{ gap: space[2.5] }}>
        <HeartTile size={56} tint={palette.dangerBg} />
        <Text style={text('screenTitle')} accessibilityRole="header">
          {`Connect ${HEALTH.name}`}
        </Text>
        <Text style={text('body')}>
          {`Auto-fill Metrics from your scale or watch. ${coachFirstName ?? 'Your coach'} sees them.`}
        </Text>
      </View>
      <View>
        <Divider edge="top" />
        {HEALTH.metrics.map((m) => (
          <SwitchRow
            key={m}
            testID={`health-switch-${m}`}
            label={METRIC_CATALOGUE[m].label}
            note={HEALTH.notes[m]}
            on={types[m]}
            onToggle={() => setTypes((t) => ({ ...t, [m]: !t[m] }))}
          />
        ))}
        <SwitchRow testID="health-switch-smm_kg" label="Muscle mass" note="Comes from InBody scans only" on={false} disabled unavailableLabel="InBody only" onToggle={() => undefined} last />
      </View>
      <Text style={text('caption')}>{`Read only. Nothing is written to ${HEALTH.name}. Turn off any time in Settings.`}</Text>
      {failed ? <ErrorText code="save_failed">{`Could not connect ${HEALTH.name}. Try again.`}</ErrorText> : null}
      {needsInstall ? (
        <View style={{ gap: space[2] }}>
          <Button testID="health-install" title={`Get ${HEALTH.name}`} onPress={() => void Linking.openURL(HEALTH.installUrl ?? '').catch(() => undefined)} />
          <Text style={[text('caption'), styles.centre]}>{`Install or update ${HEALTH.name} from Google Play, then come back here.`}</Text>
        </View>
      ) : (
        <View style={{ gap: space[2] }}>
          <Button testID="health-continue" title={none ? 'Pick at least one' : 'Continue'} onPress={() => void go()} busy={busy} disabled={none} />
          <Text style={[text('caption'), styles.centre]}>{HEALTH.askNext}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { textAlign: 'center' },
});
