import { useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { METRIC_CATALOGUE } from '@caltracker/shared';
import { AppleHealthConnect } from '@/components/metrics/apple-health-connect';
import { HeartTile, SwitchRow } from '@/components/metrics/parts';
import { Button, Card, ErrorText, Screen, TextButton } from '@/components/ui';
import { SectionLabel } from '@/components/ui/kit-parts';
import { accountListCard } from '@/components/ui/painter-account';
import { BackButton } from '@/components/ui/nav-buttons';
import { ASK_FAILED, appleHealthStatus } from '@/lib/apple-health-logic';
import { HEALTH } from '@/lib/health-source';
import { useAppleHealth } from '@/lib/apple-health-sync';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const REMOVE_FAILED = 'Could not remove the imported readings. Check your connection and try again.';

/**
 * Settings › Apple Health (Settings › Health Connect on Android: the same screen, HEALTH's metrics and words; turning
 * off also points to Health Connect, where access itself is removed): connect (the same explainer as on Metrics), or once connected the sync status, a switch per
 * metric, Sync now and Turn off (optionally removing what was brought in). iOS never says if reading was refused, so
 * "no readings found" points to iPhone Settings.
 */
export default function AppleHealthScreen() {
  const { text, space, scheme } = useTheme();
  const coach = useCoachProfile();
  const coachFirst = coach?.name.split(' ')[0] ?? null;
  const health = useAppleHealth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = health.state;

  function turnOff() {
    const body =
      HEALTH.id === 'apple_health'
        ? 'New readings stop coming in. Readings already brought in stay, unless you remove them too.'
        : 'New readings stop coming in. Readings already brought in stay, unless you remove them too. To also remove Sovafit’s access, open Health Connect › App permissions › Sovafit.';
    Alert.alert(`Turn off ${HEALTH.name}?`, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', onPress: () => void off(false) },
      { text: 'Turn off and remove data', style: 'destructive', onPress: () => void off(true) },
    ]);
  }

  async function off(remove: boolean) {
    setError(null);
    try {
      await health.turnOff(remove);
    } catch {
      setError(REMOVE_FAILED);
    }
  }

  function removeImported() {
    Alert.alert('Remove imported readings?', `This deletes every reading brought in from ${HEALTH.name}. Nothing in ${HEALTH.name} changes.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove readings',
        style: 'destructive',
        onPress: () => {
          setError(null);
          health.removeImported().catch(() => setError(REMOVE_FAILED));
        },
      },
    ]);
  }

  async function syncNow() {
    setBusy(true);
    setError(null);
    try {
      await health.syncNow();
    } finally {
      setBusy(false);
    }
  }

  const noData = state?.enabled && state.lastSyncAt !== null && !state.sawData;

  return (
    <Screen>
      <View style={{ gap: space[4] }}>
        <View style={[styles.row, { gap: space[2] }]}>
          <BackButton testID="apple-health-back" fallback="/today" />
          <Text style={text('screenTitle')} accessibilityRole="header">
            {HEALTH.name}
          </Text>
        </View>

        {!health.available ? (
          <Text style={text('body')} testID="apple-health-unavailable">
            {`${HEALTH.name} isn’t available on this device. You can still log your numbers in You › Metrics.`}
          </Text>
        ) : !state ? null : !state.enabled ? (
          <>
            <AppleHealthConnect coachFirstName={coachFirst} initial={state.types} onContinue={async (types) => void (await health.connect(types))} />
            <TextButton testID="apple-health-remove" title="Remove imported readings" destructive onPress={removeImported} />
          </>
        ) : (
          <>
            <Card variant="l1" testID="apple-health-card" style={[styles.row, { gap: space[3] }]}>
              <HeartTile tint={palette.dangerBg} />
              <View style={styles.flex}>
                <Text style={text('sectionHeading')}>Connected</Text>
                <Text style={text('caption')} testID="apple-health-status">
                  {noData ? 'No readings found yet' : appleHealthStatus(state, new Date())}
                </Text>
              </View>
            </Card>
            {noData ? (
              <Card variant="nested" testID="apple-health-no-data" style={{ gap: space[2] }}>
                <Text style={text('body')}>{HEALTH.noData}</Text>
                <TextButton
                  testID="apple-health-settings"
                  title={HEALTH.openSettingsLabel}
                  onPress={() => (HEALTH.openSettings ? HEALTH.openSettings() : void Linking.openSettings())}
                />
              </Card>
            ) : null}
            <SectionLabel>Readings to bring in</SectionLabel>
            <View style={[accountListCard(scheme), { paddingHorizontal: space[3] }]} testID="apple-health-list">
              {HEALTH.metrics.map((m) => (
                <SwitchRow
                  key={m}
                  testID={`health-switch-${m}`}
                  label={METRIC_CATALOGUE[m].label}
                  note={HEALTH.notes[m]}
                  on={state.types[m]}
                  onToggle={() => {
                    setError(null);
                    health
                      .setMetric(m, !state.types[m])
                      .catch((e: unknown) => setError(e instanceof Error && e.message !== ASK_FAILED ? e.message : HEALTH.askFailed));
                  }}
                />
              ))}
              <SwitchRow testID="health-switch-smm_kg" label="Muscle mass" note="Comes from InBody scans only" on={false} disabled unavailableLabel="InBody only" onToggle={() => undefined} last />
            </View>
            <Text style={text('caption')}>{`Only these numbers are read. Nothing is written to ${HEALTH.name}.`}</Text>
            {error ? <ErrorText code="metric_delete_failed">{error}</ErrorText> : null}
            <Button variant="secondary" testID="apple-health-sync" title="Sync now" onPress={() => void syncNow()} busy={busy} />
            <TextButton testID="apple-health-off" title={`Turn off ${HEALTH.name}`} onPress={turnOff} />
            {HEALTH.openSettings ? (
              <TextButton testID="apple-health-open-app" title={HEALTH.openSettingsLabel} onPress={() => HEALTH.openSettings?.()} />
            ) : null}
          </>
        )}
        {error && !state?.enabled ? <ErrorText code="metric_delete_failed">{error}</ErrorText> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});
