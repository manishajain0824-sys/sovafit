// Local notifications and haptics for logging. Push notifications (APNs, from the server) are in push.ts.
//   * Reminder: "Still training?" REMINDER_DELAY_MS after the last ticked set, re-scheduled on every tick, unless the
//     client switched it off (setStillTrainingEnabled). With an AMRAP running it waits until the AMRAP ends.
//   * AMRAP end: "Time's up" when a running AMRAP's time runs out with the app in the background (AMRAP plan,
//     section 5); set and cancelled by use-active-log.tsx (amrapAlarmChange). Only when allowed (never asks).
// Fixed identifiers, so scheduling again replaces the earlier one and cancelling needs no stored id.
// Every call swallows errors: a notification is never worth breaking the workout over.
import { REMINDER_DELAY_MS } from '@caltracker/shared';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { WORKOUT_NOTIFICATION_ID } from './workout-notification-model';

/** The rest alarm of earlier versions (there is no rest timer any more): cancelled at start-up, never scheduled. */
const OLD_REST_ID = 'caltracker.rest-end';
const REMINDER_ID = 'caltracker.reminder';
const SET_TIMER_ID = 'caltracker.set-timer';
const AMRAP_END_ID = 'caltracker.amrap-end';

export type NotificationData = { kind: 'reminder'; logId: string };

const warn = (what: string) => (e: unknown) =>
  console.warn(`[log-notifications] ${what}: ${e instanceof Error ? e.message : String(e)}`);

let handlerSet = false;

/** Decides how a notification shows while the app is open. Call once at start-up. */
export function initNotifications(): void {
  if (handlerSet) return;
  handlerSet = true;
  cancel(OLD_REST_ID);
  Notifications.setNotificationHandler({
    handleNotification: (n) =>
      Promise.resolve(
        // Android's ongoing workout notification (workout-notification.ts) is re-posted on every set: silent, no banner.
        n.request.identifier === WORKOUT_NOTIFICATION_ID
          ? { shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }
          : { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false },
      ),
  });
}

/** True when notifications are already allowed. Never asks: iOS asks only from Today's Turn on (or Settings). */
export async function hasPermission(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch (e) {
    warn('permission')(e);
    return false;
  }
}

function schedule(identifier: string, seconds: number, content: Notifications.NotificationContentInput): void {
  Notifications.scheduleNotificationAsync({
    identifier,
    content,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.max(1, Math.round(seconds)) },
  }).catch(warn(`schedule ${identifier}`));
}

function cancel(identifier: string): void {
  Notifications.cancelScheduledNotificationAsync(identifier).catch(warn(`cancel ${identifier}`));
}

/** The client's "Still training?" switch (Settings -> Notifications). Off cancels it and stops scheduling it. */
let stillTrainingOn = true;

export function setStillTrainingEnabled(on: boolean): void {
  stillTrainingOn = on;
  if (!on) cancelReminder();
}

/** `seconds`: from now (default: a full REMINDER_DELAY_MS, for a tick just made). */
export function scheduleReminder(name: string, logId: string, seconds = REMINDER_DELAY_MS / 1000): void {
  if (!stillTrainingOn) return;
  const data: NotificationData = { kind: 'reminder', logId };
  schedule(REMINDER_ID, seconds, {
    body: `Still training? 💪 Tap to finish your ${name} workout.`,
    sound: true,
    data,
  });
}

export function cancelReminder(): void {
  cancel(REMINDER_ID);
}

/** The set timer's end (Luis #72): a sound + banner when it reaches zero with the app in the background. Only when allowed (never asks). */
export function scheduleSetTimerEnd(seconds: number): void {
  void hasPermission().then((ok) => {
    if (ok) schedule(SET_TIMER_ID, seconds, { body: "Time's up ⏱", sound: true });
  });
}

export function cancelSetTimerEnd(): void {
  cancel(SET_TIMER_ID);
}

/** A running AMRAP's end, `seconds` from now: the set timer's sound and words. Only when allowed (never asks). */
export function scheduleAmrapEnd(seconds: number): void {
  void hasPermission().then((ok) => {
    if (ok) schedule(AMRAP_END_ID, seconds, { body: "Time's up ⏱", sound: true });
  });
}

export function cancelAmrapEnd(): void {
  cancel(AMRAP_END_ID);
}

/** Two firm taps when the set timer ends with the app open. */
export function timerEndHaptic(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(warn('haptic'));
}

/** The sticker reveal's one haptic (reveal-motion.ts picks the style). */
export function revealHaptic(style: 'light' | 'medium' | 'heavy'): void {
  const s = style === 'heavy' ? Haptics.ImpactFeedbackStyle.Heavy : style === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light;
  Haptics.impactAsync(s).catch(warn('haptic'));
}

/** Light tap when a set is ticked. */
export function tapHaptic(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(warn('haptic'));
}

function reminderLogId(r: Notifications.NotificationResponse): string | null {
  const data = r.notification.request.content.data as Partial<NotificationData> | undefined;
  return data?.kind === 'reminder' && typeof data.logId === 'string' ? data.logId : null;
}

/**
 * The log a tapped reminder belongs to, so the app can open it. Returns an unsubscribe function.
 * Also covers the tap that launched the app from closed, which the listener misses: that response is read once
 * on start-up and then cleared, so it never opens the log again on a later mount.
 */
export function onReminderTapped(open: (logId: string) => void): () => void {
  let active = true;
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const id = reminderLogId(r);
    if (!id) return;
    Notifications.clearLastNotificationResponseAsync().catch(warn('clear last response'));
    open(id);
  });
  Notifications.getLastNotificationResponseAsync()
    .then(async (r) => {
      const id = r ? reminderLogId(r) : null;
      if (!id) return;
      await Notifications.clearLastNotificationResponseAsync();
      if (active) open(id);
    })
    .catch(warn('last response'));
  return () => {
    active = false;
    sub.remove();
  };
}

/**
 * Sign out / Delete account: cancels every scheduled local notification (the "Still training?" reminder names the
 * workout) and clears the delivered ones from Notification Center, so nothing of the last account shows. Never throws.
 */
export async function clearAllLocalNotifications(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync().catch(warn('cancel all'));
  await Notifications.dismissAllNotificationsAsync().catch(warn('dismiss all'));
}
