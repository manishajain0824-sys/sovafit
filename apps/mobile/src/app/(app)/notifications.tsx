import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { DEFAULT_PUSH_PREFS, withType, type PushPrefs } from '@caltracker/shared';
import { NotificationsOffBanner } from '@/components/push/notifications-off-banner';
import { ChevronIcon } from '@/components/settings/icons';
import { TimeOptionsSheet } from '@/components/settings/time-options-sheet';
import { ErrorText, Screen, TextButton } from '@/components/ui';
import { clockLabel, notificationsPaused, prefsEditable, prefsNote, settingsSections, type SettingsRow, type TimeField } from '@/lib/notification-settings-logic';
import { coachFirstName } from '@/lib/coach-tab';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { DEVICE, SETTINGS_APP } from '@/lib/platform-copy';
import { usePush } from '@/lib/use-push';
import { pressedOpacity } from '@/theme/theme';
import { Card } from '@/components/ui/card';
import { switchStyle } from '@/components/ui/painter-coach';
import { iconButtonStyle, ladderText } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';
import { Divider } from '@/components/ui/divider';

const TIME_TITLES: Record<TimeField, string> = {
  reminderTime: 'Reminder time',
  quietStart: 'Quiet hours from',
  quietEnd: 'Quiet hours to',
};

/**
 * Settings -> Notifications: a switch per notification type in three groups (Workouts & reminders, Messages from <coach>,
 * Community), the daily reminder time and quiet hours (approved
 * Notifications board). When iOS has notifications off for the app, a notice says so and opens iPhone Settings (or
 * asks, the first time), and the switches show as paused. Back returns to Settings (one step). Changes save at once and are put back if saving fails.
 */
export default function NotificationsSettingsScreen() {
  const router = useRouter();
  const { text, space, scheme } = useTheme();
  const { permission, prefs, prefsSource, updatePrefs } = usePush();
  const editable = prefsEditable(prefsSource);
  const note = prefsNote(prefsSource);
  const [editing, setEditing] = useState<TimeField | null>(null);
  const [error, setError] = useState<ShownError | null>(null);
  const current = prefs ?? DEFAULT_PUSH_PREFS;
  const coach = coachFirstName(useCoachProfile()?.name);
  // iOS has notifications off for the app: the switches keep their settings but are shown paused (dimmed).
  const paused = notificationsPaused(permission);

  const save = (next: PushPrefs) => {
    setError(null);
    updatePrefs(next).catch(() => setError({ code: 'notifications_save_failed' }));
  };

  const toggle = (row: SettingsRow) => {
    if (row.kind === 'switch') save(withType(current, row.type, !row.on));
    else if (row.kind === 'quiet') save({ ...current, quietEnabled: !row.on });
  };

  return (
    <Screen>
      <View style={[styles.row, { gap: space[2] }]}>
        <Pressable
          testID="notifications-settings-back"
          accessibilityRole="button"
          accessibilityLabel="Back to Settings"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))}
          style={({ pressed }) => [iconButtonStyle(scheme).box, styles.back, pressed && styles.pressed]}
        >
          <ChevronIcon direction="left" />
        </Pressable>
        <Text style={text('screenTitle')} accessibilityRole="header">
          Notifications
        </Text>
      </View>

      <NotificationsOffBanner />

      {error ? <ErrorText testID="notifications-error" code={error.code}>{error.text}</ErrorText> : null}
      {note ? (
        <Text style={text('caption')} testID="notifications-prefs-note">
          {note}
        </Text>
      ) : null}

      {settingsSections(current, coach).map((section, s) => (
        <View key={section.title} style={{ gap: space[2] }}>
          <Text style={[ladderText('sectionLabel', scheme), { paddingHorizontal: space[1] }]} accessibilityRole="header">
            {section.title}
          </Text>
          <Card variant={s === 0 ? 'hero' : 'l1'} style={styles.group}>
            {section.rows.map((row, i) => (
              <SettingsRowView
                key={row.kind === 'switch' ? row.type : row.kind === 'time' ? row.field : 'quiet'}
                row={row}
                last={i === section.rows.length - 1}
                disabled={!editable}
                paused={paused}
                onToggle={() => toggle(row)}
                onTime={(field) => setEditing(field)}
              />
            ))}
          </Card>
        </View>
      ))}

      {Platform.OS === 'ios' ? (
        <View style={{ gap: space[1], paddingHorizontal: space[1] }}>
          <Text style={text('caption')} testID="notifications-previews-note">
            To hide message text on the lock screen, set Show Previews to When Unlocked in iOS Settings {'>'} Notifications {'>'} Sovafit.
          </Text>
          <View style={styles.start}>
            <TextButton testID="notifications-previews-open-settings" title={`Open ${SETTINGS_APP}`} onPress={() => void Linking.openSettings()} />
          </View>
        </View>
      ) : null}

      <TimeOptionsSheet
        title={editing ? TIME_TITLES[editing] : ''}
        value={editing ? current[editing] : null}
        visible={editing !== null}
        onClose={() => setEditing(null)}
        onPick={(time) => {
          if (editing) save({ ...current, [editing]: time });
          setEditing(null);
        }}
      />
    </Screen>
  );
}

function SettingsRowView({
  row,
  last,
  disabled,
  paused,
  onToggle,
  onTime,
}: {
  row: SettingsRow;
  last: boolean;
  disabled: boolean;
  paused: boolean;
  onToggle: () => void;
  onTime: (field: TimeField) => void;
}) {
  const { text, space, scheme } = useTheme();
  const sw = switchStyle(row.kind !== 'time' && row.on, scheme);
  const label = (
    <View style={[styles.flex, { gap: 2 }]}>
      <Text style={text('sectionHeading')}>{row.label}</Text>
      {row.hint ? <Text style={text('caption')}>{row.hint}</Text> : null}
      {paused && row.kind === 'switch' && row.on ? <Text style={text('caption')}>Paused</Text> : null}
    </View>
  );
  const frame = [styles.item, { gap: space[3], paddingHorizontal: space[4] }];
  const line = last ? null : <Divider inset={space[4]} />;
  if (row.kind === 'time') {
    return (
      <Pressable
        testID={`notif-time-${row.field}`}
        accessibilityRole="button"
        accessibilityLabel={`${row.label}, ${clockLabel(row.value)}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onTime(row.field)}
        style={({ pressed }) => [...frame, (pressed || disabled) && styles.pressed]}
      >
        {label}
        <Text style={text('sectionHeading')}>{clockLabel(row.value)}</Text>
        <ChevronIcon size={16} />
        {line}
      </Pressable>
    );
  }
  return (
    <Pressable
      testID={row.kind === 'switch' ? `notif-switch-${row.type}` : 'notif-switch-quiet'}
      accessibilityRole="switch"
      accessibilityLabel={paused ? `${row.label}, paused while ${DEVICE} notifications are off` : row.label}
      accessibilityState={{ checked: row.on, disabled }}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => [...frame, (pressed || disabled) && styles.pressed, paused && styles.paused]}
    >
      {label}
      <View style={[styles.track, sw.track]}>
        <View style={[styles.knob, sw.knob]} />
      </View>
      {line}
    </Pressable>
  );
}

const TRACK_W = 52;
const TRACK_H = 32;
const KNOB = 22;

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  back: {
    width: tapTarget.min,
    height: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: pressedOpacity },
  group: { padding: 0, gap: 0 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 6 },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    borderWidth: borderWidth.card,
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
  paused: { opacity: 0.55 },
});
