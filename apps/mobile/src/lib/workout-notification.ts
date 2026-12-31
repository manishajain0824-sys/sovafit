// Android's side of the lock-screen workout card: an ongoing notification (expo-notifications, no native code and no
// foreground service), behind the same shape as the iPhone's LockCard module so lock-card-bridge.tsx drives both.
//   * show(plan): keeps the plan and posts its current step (workout-notification-model.ts), replacing in place;
//   * "✓ Log set": queues a tick (kept on the phone), shows the next step at once from the plan (as Swift does) and
//     tells the bridge, which applies it through the in-app ✓'s path;
//   * a tap opens the logging screen on that set (onOpen), "All sets done" opens the finish sheet;
//   * end(): removes it.
// Android only runs "✓ Log set" while the app's process is alive (in the background is fine). If Android had closed
// the app, the press waits in that process until the app opens, or is lost with it: the notification then doesn't
// move on, so it never looks logged when it isn't. Every call swallows errors: a notification is never worth
// breaking the workout over.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { EventSubscription } from 'expo';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { parseLockTicks, type LockCardPlan, type LockTick } from './lock-card-model';
import {
  LOG_SET_ACTION_ID,
  LOG_SET_LABEL,
  WORKOUT_CATEGORY_ID,
  WORKOUT_CHANNEL_ID,
  WORKOUT_CHANNEL_NAME,
  WORKOUT_NOTIFICATION_ID,
  openTarget,
  queueTick,
  tickFromAction,
  workoutDataOf,
  workoutNotification,
} from './workout-notification-model';

/** Ticks waiting for the app, kept across a restart (the iPhone keeps them in the app group). */
const TICKS_KEY = 'caltracker.lockCard.androidTicks';

type OpenTarget = ReturnType<typeof openTarget>;

const warn = (what: string) => (e: unknown) =>
  console.warn(`[workout-notification] ${what}: ${e instanceof Error ? e.message : String(e)}`);

let ticks: LockTick[] = [];
let plan: LockCardPlan | null = null;
/** The content last posted, so an unchanged plan isn't posted again on every keystroke. */
let posted: string | null = null;
let permitted: boolean | null = null;
const tickListeners = new Set<() => void>();
const openListeners = new Set<(t: OpenTarget) => void>();

function refreshPermission(): void {
  Notifications.getPermissionsAsync()
    .then((p) => {
      permitted = p.granted;
    })
    .catch(warn('permission'));
}

let setup: Promise<void> | null = null;
/** The channel and the "✓ Log set" category, once per app run. */
function ensureSetup(): Promise<void> {
  setup ??= (async () => {
    await Notifications.setNotificationChannelAsync(WORKOUT_CHANNEL_ID, {
      name: WORKOUT_CHANNEL_NAME,
      importance: Notifications.AndroidImportance.LOW,
      sound: null,
      enableVibrate: false,
      showBadge: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationCategoryAsync(WORKOUT_CATEGORY_ID, [
      // Logs without opening the app (the process runs it in the background).
      { identifier: LOG_SET_ACTION_ID, buttonTitle: LOG_SET_LABEL, options: { opensAppToForeground: false } },
    ]);
  })().catch((e: unknown) => {
    setup = null;
    warn('setup')(e);
  });
  return setup;
}

async function post(): Promise<void> {
  if (!plan) return;
  const n = workoutNotification(plan, ticks);
  const key = JSON.stringify(n);
  if (key === posted) return;
  await ensureSetup();
  await Notifications.scheduleNotificationAsync({
    identifier: WORKOUT_NOTIFICATION_ID,
    content: {
      title: n.title,
      subtitle: n.subtitle,
      body: n.body,
      data: n.data,
      // Ongoing: not swiped away while the workout runs (Android 14+ allows it; the next change brings it back).
      sticky: true,
      autoDismiss: false,
      sound: false,
      priority: Notifications.AndroidNotificationPriority.LOW,
      ...(n.categoryIdentifier ? { categoryIdentifier: n.categoryIdentifier } : {}),
    },
    trigger: { channelId: WORKOUT_CHANNEL_ID },
  });
  posted = key;
}

function saveTicks(): void {
  AsyncStorage.setItem(TICKS_KEY, JSON.stringify(ticks)).catch(warn('save ticks'));
}

function handle(r: Notifications.NotificationResponse): boolean {
  if (r.notification.request.identifier !== WORKOUT_NOTIFICATION_ID) return false;
  const data = workoutDataOf(r.notification.request.content.data);
  if (!data) return false;
  if (r.actionIdentifier === LOG_SET_ACTION_ID) {
    const now = new Date();
    const tick = tickFromAction(data, now, `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`);
    if (!tick) return true;
    ticks = queueTick(ticks, tick);
    saveTicks();
    // The next set at once, from the plan (the app catches up when the bridge applies the tick).
    posted = null;
    post().catch(warn('post after tick'));
    for (const l of [...tickListeners]) l();
    return true;
  }
  if (r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    // Android removes the notification on a tap: forget what was posted and put it back.
    posted = null;
    post().catch(warn('post after open'));
    const target = openTarget(data);
    for (const l of [...openListeners]) l(target);
  }
  return true;
}

let started = false;
/** Listens from the first import, so a press made while the app was in the background is not missed. */
function start(): void {
  if (started) return;
  started = true;
  refreshPermission();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') refreshPermission();
  });
  AsyncStorage.getItem(TICKS_KEY)
    .then((raw) => {
      const saved = parseLockTicks(raw);
      if (saved.length === 0) return;
      for (const t of saved) ticks = queueTick(ticks, t);
      for (const l of [...tickListeners]) l();
    })
    .catch(warn('read ticks'));
  Notifications.addNotificationResponseReceivedListener((r) => {
    if (handle(r)) Notifications.clearLastNotificationResponseAsync().catch(warn('clear last response'));
  });
}

/** The LockCard module's shape (lock-card-native.ts), on Android. */
export const workoutNotificationNative = {
  isSupported: (): boolean => true,
  /** Notifications are allowed for the app (unknown counts as allowed until Android has answered). */
  isEnabled: (): boolean => {
    refreshPermission();
    return permitted ?? true;
  },
  hasButtons: (): boolean => true,
  show: async (planJSON: string): Promise<void> => {
    start();
    plan = JSON.parse(planJSON) as LockCardPlan;
    await post();
  },
  end: async (): Promise<void> => {
    plan = null;
    posted = null;
    await Notifications.dismissNotificationAsync(WORKOUT_NOTIFICATION_ID);
  },
  pendingTicks: (): string => JSON.stringify(ticks),
  clearTicks: (ids: string[]): void => {
    const drop = new Set(ids);
    ticks = ticks.filter((t) => !drop.has(t.id));
    saveTicks();
  },
  addListener: (_event: 'onTick', listener: () => void): EventSubscription => {
    tickListeners.add(listener);
    return { remove: () => void tickListeners.delete(listener) };
  },
  /** A tap on the notification: where to open. Also the tap that launched the app from closed. */
  onOpen: (listener: (t: OpenTarget) => void): (() => void) => {
    start();
    openListeners.add(listener);
    let active = true;
    Notifications.getLastNotificationResponseAsync()
      .then(async (r) => {
        if (!r || r.notification.request.identifier !== WORKOUT_NOTIFICATION_ID) return;
        if (r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
        const data = workoutDataOf(r.notification.request.content.data);
        if (!data) return;
        await Notifications.clearLastNotificationResponseAsync();
        if (active) listener(openTarget(data));
      })
      .catch(warn('last response'));
    return () => {
      active = false;
      openListeners.delete(listener);
    };
  },
  start,
};
