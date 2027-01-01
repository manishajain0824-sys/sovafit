import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { foodRegionsLabel, formatBirthDate, profileSexRowValue, type DistanceUnit, type Units } from '@caltracker/shared';
import { SwitchRow } from '@/components/metrics/parts';
import { AppearanceList } from '@/components/settings/appearance-list';
import { AssistantSwitch } from '@/components/settings/assistant-switch';
import { ProfilePhotoButton } from '@/components/profile/profile-photo';
import { BackCircle, SettingsGroup, SettingsRow } from '@/components/settings/settings-list';
import { accountGroupTitle } from '@/components/ui/painter-account';
import { Button, ErrorText, Screen } from '@/components/ui';
import { appleHealthStatus } from '@/lib/apple-health-logic';
import { useAssistantChoice } from '@/lib/assistant-choice';
import { useMyBirthDate } from '@/lib/birth-date-api';
import { useMySex } from '@/lib/profile-sex-api';
import { useFoodRegions } from '@/lib/use-food-regions';
import { useAppleHealth } from '@/lib/apple-health-sync';
import { HEALTH } from '@/lib/health-source';
import { coachFirstName } from '@/lib/coach-tab';
import { HELP_LEGAL_ROWS } from '@/lib/help-legal';
import { NOTIFICATION_GROUPS, groupState, groupTitle, notificationsPaused } from '@/lib/notification-settings-logic';
import { lockCardNative } from '@/lib/lock-card-native';
import { canPreviewLoggerV2, setLoggerV2Preview, thisBuild, useLoggerV2Preview } from '@/lib/logger-v2-flag';
import { useLockCardPref } from '@/lib/lock-card-pref';
import { appRelease, openHelpLegal } from '@/lib/open-help-legal';
import { useSession } from '@/lib/session';
import { accountLine } from '@/lib/settings-logic';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { fetchFullName, readCachedFullName } from '@/lib/today-api';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { usePush } from '@/lib/use-push';
import { useSaveDistanceUnit, useSaveUnits, useUnitPrefs, useUnits } from '@/lib/use-units';
import { useShareUsage } from '@/lib/usage-sharing';
import type { ShownError } from '@/lib/error-shown';
import { palette, pressedOpacity, segmentOnEdge, segmentOnFill, segmentOnText } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { SETTINGS_APP } from '@/lib/platform-copy';

/**
 * Profile (TH7; was "Settings", approved Settings board 2026-11-19), opened from the initials at the top of Today. The
 * account (with the profile photo: AV1, build 13), then APPEARANCE (Match my phone / Light / Dark, applied at once), then everything as before. A screen of its own so Back from Notifications, Apple Health or
 * Privacy comes back here (one step). The account (name, email, coach), then ACCOUNT (Weight kg/lb, Distance km/mi, Privacy & delete
 * account), WORKOUTS (the lock-screen card, iPhone), CONNECTIONS (Apple Health), NOTIFICATIONS (three groups, "Paused" with a way to iPhone Settings while iOS
 * has them off), HELP (help, terms & privacy, version) and Sign out, which asks first. Delete account lives under
 * Privacy, away from Sign out.
 */
export default function SettingsScreen() {
  const { text, space, scheme } = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const email = session?.user.email ?? null;
  const foodRegions = useFoodRegions(userId).regions;
  const coach = coachFirstName(useCoachProfile()?.name) ?? null;
  const name = useCachedLoad(
    userId,
    () => (userId ? readCachedFullName(userId) : Promise.resolve(null)),
    () => (userId ? fetchFullName(userId) : Promise.resolve(null)),
    0,
  ).data;
  const { prefs, permission, requestPermission } = usePush();
  const paused = notificationsPaused(permission);
  const health = useAppleHealth();
  const dob = useMyBirthDate(userId);
  const sex = useMySex(userId);
  const assistant = useAssistantChoice();

  // Sign out forgets everything this phone saved, unsent items too: askToSignOut says so first.
  const confirmSignOut = () => void askToSignOut();

  const openLegal = () =>
    Alert.alert('Terms & privacy policy', undefined, [
      ...HELP_LEGAL_ROWS.filter((r) => r.key !== 'help').map((r) => ({ text: r.label, onPress: () => void openHelpLegal(r) })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);

  const help = HELP_LEGAL_ROWS.find((r) => r.key === 'help');

  return (
    <Screen>
      <View style={{ gap: space[2.5] }}>
        <View style={styles.start}>
          <BackCircle testID="settings-close" label="Back to Today" fallback="/today" />
        </View>
        <Text style={text('screenTitle')} accessibilityRole="header" testID="profile-title">
          Profile
        </Text>
      </View>

      {/* The photo is its own button (AV1); the name and email read as one line after it. */}
      <View style={[styles.account, { gap: space[4] }]} testID="settings-account">
        <ProfilePhotoButton userId={userId} name={name} email={email} />
        <View style={styles.flex} accessible accessibilityLabel={[name, accountLine(email, coach)].filter(Boolean).join(', ')}>
          {name ? (
            <Text style={[text('sectionHeading'), styles.name]} testID="settings-name">
              {name}
            </Text>
          ) : null}
          <Text style={[text('body'), styles.muted]} testID="settings-workspace">
            {accountLine(email, coach)}
          </Text>
        </View>
      </View>

      {/* Dark mode draws only on iOS so far (theme/dynamic-color.ts returns the light colour elsewhere), so Android
          doesn't offer a choice that would do nothing (the Android emulator check, 1 Dec 2026). */}
      <View>
        <Text style={accountGroupTitle(scheme)} accessibilityRole="header">
          Appearance
        </Text>
        <AppearanceList />
      </View>

      <SettingsGroup title="Account">
        <SettingsRow testID="settings-units" label="Weight" accessory={<WeightUnitSwitch />} />
        <SettingsRow testID="settings-distance-unit" label="Distance" accessory={<DistanceUnitSwitch />} />
        <SettingsRow testID="settings-profile-card" label="Edit my profile card" onPress={() => router.push('/community/profile-card')} />
        <SettingsRow
          testID="settings-dob"
          label="Date of birth"
          value={dob === undefined ? null : dob ? formatBirthDate(dob) : 'Add'}
          onPress={() => router.push('/date-of-birth')}
        />
        <SettingsRow
          testID="settings-food-region"
          label="Food region"
          value={foodRegions === undefined ? null : foodRegionsLabel(foodRegions)}
          onPress={() => router.push('/food-region')}
        />
        <SettingsRow testID="settings-food-notes" label="Food notes" onPress={() => router.push('/food/notes')} />
        <SettingsRow
          testID="settings-sex"
          label="Sex"
          value={sex === undefined ? null : profileSexRowValue(sex)}
          onPress={() => router.push('/sex')}
        />
        <SettingsRow testID="settings-privacy-delete" label="Privacy & delete account" onPress={() => router.push('/privacy')} />
      </SettingsGroup>

      <SettingsGroup title="Privacy" hero={assistant.choice !== null}>
        <ShareUsageSwitch />
        {assistant.choice ? <AssistantSwitch choice={assistant.choice} coach={coach} set={assistant.set} /> : null}
      </SettingsGroup>

      {lockCardNative.isSupported() ? (
        <SettingsGroup title="Workouts">
          <LockCardSwitch />
        </SettingsGroup>
      ) : null}

      {health.available && health.state ? (
        <SettingsGroup title="Connections">
          <SettingsRow
            testID="settings-apple-health"
            label={HEALTH.name}
            value={health.state.enabled ? appleHealthStatus(health.state, new Date()) : 'Connect'}
            onPress={() => router.push('/apple-health')}
          />
        </SettingsGroup>
      ) : null}

      <SettingsGroup title={paused ? `Notifications · off in ${SETTINGS_APP}` : 'Notifications'} testID="settings-notifications-group">
        {paused ? (
          <SettingsRow
            testID="settings-notifications-open"
            label={permission === 'undetermined' ? 'Turn on notifications' : `Turn on in ${SETTINGS_APP}`}
            value={permission === 'undetermined' ? 'Turn on' : 'Open'}
            onPress={() => {
              if (permission === 'undetermined') void requestPermission();
              else void Linking.openSettings();
            }}
          />
        ) : null}
        {NOTIFICATION_GROUPS.map((g, i) => (
          <SettingsRow
            key={g}
            // The first group keeps the old row's id, so flows that open Notifications still find it.
            testID={i === 0 ? 'settings-notifications' : `settings-notifications-${g}`}
            label={groupTitle(g, coach)}
            value={groupState(prefs, permission, g)}
            dimmed={paused}
            onPress={() => router.push('/notifications')}
          />
        ))}
      </SettingsGroup>

      {/* Hidden in production: a development or staging build only (logger-v2-flag.ts). */}
      {canPreviewLoggerV2(thisBuild()) ? (
        <SettingsGroup title="Preview">
          <LoggerV2PreviewSwitch />
        </SettingsGroup>
      ) : null}

      <SettingsGroup title="Help">
        {help ? <SettingsRow testID="settings-help" label="Help & contact" onPress={() => void openHelpLegal(help)} /> : null}
        <SettingsRow testID="settings-legal" label="Terms & privacy policy" onPress={openLegal} />
        <SettingsRow testID="settings-version" label="Version" value={appRelease()} />
      </SettingsGroup>

      <View style={{ paddingTop: space[2] }}>
        <Button variant="secondary" title="Sign out" testID="sign-out" onPress={confirmSignOut} />
      </View>
    </Screen>
  );
}

/**
 * "Lock-screen card" (approved Live Activity boards): a workout in progress shows on the lock screen and in the
 * Dynamic Island, with ✓ to log the set; on Android, an ongoing notification with "✓ Log set". On by default; off
 * ends the card at once.
 */
function LockCardSwitch() {
  const { space } = useTheme();
  const { on, set } = useLockCardPref();
  // iOS can switch Live Activities off for the app (iPhone Settings > CalTracker): say so instead of a switch that
  // seems to do nothing. Read again on return from iPhone Settings.
  const [allowed, setAllowed] = useState(() => lockCardNative.isEnabled());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setAllowed(lockCardNative.isEnabled());
    });
    return () => sub.remove();
  }, []);
  if (on === null) return null;
  return (
    <View style={{ paddingHorizontal: space[3] }}>
      <SwitchRow
        testID="settings-lock-card"
        label={Platform.OS === 'android' ? 'Workout notification' : 'Lock-screen card'}
        note={lockCardNote(allowed)}
        on={on}
        onToggle={() => void set(!on)}
        last
      />
    </View>
  );
}

/** The switch's note; Android's card is an ongoing notification, which needs notifications allowed. */
function lockCardNote(allowed: boolean): string {
  if (Platform.OS === 'android') {
    return allowed ? 'Your current set, with Log set, on the lock screen during a workout' : 'Notifications are off for Sovafit in Android Settings';
  }
  return allowed ? 'Log sets from the lock screen during a workout' : 'Live Activities are off for Sovafit in iPhone Settings';
}

/** "New logger (preview)": off by default; on draws logger v2 on this phone (development or staging build only). */
function LoggerV2PreviewSwitch() {
  const { space } = useTheme();
  const on = useLoggerV2Preview();
  return (
    <View style={{ paddingHorizontal: space[3] }}>
      <SwitchRow
        testID="settings-logger-v2"
        label="New logger (preview)"
        note="Luis's layout for logging workouts. Test builds only; reopen the workout to see it."
        on={on}
        onToggle={() => void setLoggerV2Preview(!on)}
        last
      />
    </View>
  );
}

const SHARE_USAGE_LABEL = 'Share anonymous usage statistics';
const SHARE_USAGE_NOTE = 'Which screens and buttons get used, never your workouts, meals or messages. Applies on all your devices.';

/**
 * "Share anonymous usage statistics" (privacy policy: consent can be withdrawn at any time). On until switched off;
 * saved to the account, so it follows the person to their other devices. Off stops analytics on this phone at once.
 */
function ShareUsageSwitch() {
  const { space } = useTheme();
  const { on, set } = useShareUsage();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  if (on === null) return null;
  const toggle = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await set(!on);
    } catch {
      setError({ code: 'save_failed' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={{ paddingHorizontal: space[3], paddingVertical: space[3] }}>
      <SwitchRow testID="settings-share-usage" label={SHARE_USAGE_LABEL} note={SHARE_USAGE_NOTE} on={on} disabled={saving} onToggle={() => void toggle()} last />
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
    </View>
  );
}

const COMPACT_SEGMENT = 28;
const COMPACT_SLOP = { top: (tapTarget.min - COMPACT_SEGMENT) / 2, bottom: (tapTarget.min - COMPACT_SEGMENT) / 2, left: 0, right: 0 };

/** kg / lb on the Weight row: saves as soon as one is tapped. */
function WeightUnitSwitch() {
  const units = useUnits();
  const save = useSaveUnits();
  if (!units) return null;
  return <UnitSegments options={WEIGHT_OPTIONS} value={units} save={save} groupLabel="Weight units" testIDPrefix="units" />;
}

/**
 * km / mi on the Distance row, separate from kg/lb (lb for the bar and km for a run is common). Shows what distances
 * read in now (the saved choice, else the phone's region, else kg/lb) and saves as soon as one is tapped.
 */
function DistanceUnitSwitch() {
  const prefs = useUnitPrefs();
  const save = useSaveDistanceUnit();
  if (!prefs) return null;
  return <UnitSegments options={DISTANCE_OPTIONS} value={prefs.distance} save={save} groupLabel="Distance units" testIDPrefix="distance" />;
}

const WEIGHT_OPTIONS: ReadonlyArray<{ value: Units; label: string }> = [
  { value: 'kg', label: 'Kilograms' },
  { value: 'lb', label: 'Pounds' },
];
const DISTANCE_OPTIONS: ReadonlyArray<{ value: DistanceUnit; label: string }> = [
  { value: 'km', label: 'Kilometres' },
  { value: 'mi', label: 'Miles' },
];

/** A two-way unit switch. Selected = card pill with a text outline (UI rules §2.3). */
function UnitSegments<T extends string>({
  options,
  value,
  save,
  groupLabel,
  testIDPrefix,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  save: (next: T) => Promise<void>;
  groupLabel: string;
  testIDPrefix: string;
}) {
  const { text, space, radius, hairline } = useTheme();
  const [error, setError] = useState<ShownError | null>(null);
  const pick = async (next: T) => {
    if (next === value) return;
    setError(null);
    try {
      await save(next);
    } catch {
      setError({ code: 'units_save_failed' });
    }
  };
  return (
    <View style={{ gap: space[1], alignItems: 'flex-end' }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={groupLabel} style={[styles.segments, { borderRadius: radius.pill, padding: 2 }]}>
        {options.map(({ value: u, label }) => {
          const on = u === value;
          return (
            <Pressable
              key={u}
              testID={`${testIDPrefix}-${u}`}
              onPress={() => void pick(u)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={label}
              hitSlop={COMPACT_SLOP}
              style={({ pressed }) => [styles.segment, { borderRadius: radius.pill, paddingHorizontal: space[3] }, on && styles.segmentOn, hairline(), pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[text('sectionHeading'), styles.segmentText, on ? styles.segmentOnLabel : styles.segmentLabel]} maxFontSizeMultiplier={1.4}>
                {u}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <ErrorText code={error.code}>{error.text}</ErrorText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  flex: { flex: 1 },
  account: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 18 },
  muted: { color: palette.text2 },
  segments: { flexDirection: 'row', backgroundColor: palette.fill },
  // Compact (build 13): 28 pt segments in a 32 pt pill, still a 44 pt touch area through hitSlop.
  segment: { minHeight: COMPACT_SEGMENT, minWidth: tapTarget.min, alignItems: 'center', justifyContent: 'center', borderWidth: borderWidth.secondaryButton, borderColor: 'transparent' },
  segmentOn: { backgroundColor: segmentOnFill, borderColor: segmentOnEdge },
  segmentOnLabel: { color: segmentOnText },
  segmentLabel: { color: palette.text2 },
  segmentText: { fontSize: 14 },
});
