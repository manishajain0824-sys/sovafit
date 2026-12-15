// Push notifications on this phone: permission, the device token the server sends to, taps and the badge.
// The server (supabase/functions/send-push) sends straight to APNs (iPhone) or FCM HTTP v1 (Android), so this registers
// the raw device token (getDevicePushTokenAsync: the APNs token on iOS, the FCM registration token on Android), not an
// Expo push token. Every call swallows errors: a notification is never worth
// breaking the app over. Rules (badge, where a tap opens) live in push-logic.ts.
import * as Application from 'expo-application';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { deviceSecret } from './device-secret';
import { track } from './analytics/client';
import { reportError } from './error-reporting';
import { isNetworkFailure } from './network-failure';
import { ensurePushChannels } from './push-channels';
import { pushDataOf } from './push-logic';
import { supabase } from './supabase';
import { parseBuild } from './update-gate';

export type PushPermission = 'granted' | 'denied' | 'undetermined';

const warn = (what: string) => (e: unknown) => {
  console.warn(`[push] ${what}: ${e instanceof Error ? e.message : String(e)}`);
  // No signal is not a bug.
  if (!isNetworkFailure(e)) reportError('push', e, { step: what });
};

/** push_status goes out once per app session (registration health by build). */
let statusSent = false;
function pushStatus(permission: PushPermission | 'unknown', registered: boolean): void {
  if (statusSent) return;
  statusSent = true;
  track('push_status', { permission, registered, build: parseBuild(Application.nativeBuildVersion) ?? 0 });
}

/** The token registered in this app session, so Sign out can remove it without asking iOS again. */
let currentToken: string | null = null;

function toPermission(p: Notifications.NotificationPermissionsStatus): PushPermission {
  if (p.granted) return 'granted';
  // Android 13+ reports 'denied' before the app has ever asked; canAskAgain says the system prompt can still show
  // (the Android emulator check, 1 Dec 2026: Profile said "Turn on in Settings" on a fresh install). iOS unchanged.
  if (Platform.OS === 'android' && p.canAskAgain) return 'undetermined';
  return p.status === Notifications.PermissionStatus.UNDETERMINED ? 'undetermined' : 'denied';
}

export async function osPermission(): Promise<PushPermission> {
  try {
    return toPermission(await Notifications.getPermissionsAsync());
  } catch (e) {
    warn('permission')(e);
    return 'denied';
  }
}

/** Asks iOS (alerts, sounds and the app-icon badge). iOS shows its alert once; later calls just answer. */
export async function requestPushPermission(): Promise<boolean> {
  try {
    // Android 13+ shows its prompt only once the app has a notification channel (Expo docs); none existed yet, so
    // "Turn on" did nothing on the Android emulator (1 Dec 2026). Normally made at start-up already (push-channels.ts).
    if (Platform.OS === 'android') await ensurePushChannels();
    const asked = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: true },
    });
    return asked.granted;
  } catch (e) {
    warn('request permission')(e);
    return false;
  }
}

/** The warning for a refused register, naming the likely cause when the server says the token is tied elsewhere. */
export function registerErrorMessage(error: { code?: string; message: string }, sentSecret: boolean): string {
  if (error.code === '42501' && /another device/.test(error.message)) {
    return `${error.message}: this token is tied to another install's secret (${
      sentSecret ? 'this install sent a different one' : 'this install sent none: Keychain unavailable'
    }), so this phone gets no pushes for this account`;
  }
  return error.message;
}

/** The token as the server stores it: APNs tokens lower-case hex; FCM tokens are opaque and kept verbatim. */
export function cleanToken(token: string): string {
  return Platform.OS === 'android' ? token : token.toLowerCase();
}

async function register(token: string): Promise<void> {
  const clean = cleanToken(token);
  // The install's secret lets the server tell this phone (signing in as someone else) from a stranger who knows
  // the token. Without one (Keychain unavailable) the call is what an older build sends.
  const secret = await deviceSecret();
  const build = parseBuild(Application.nativeBuildVersion);
  const { error } = await supabase.rpc('register_push_device', {
    p_token: clean,
    p_app_version: (Application.nativeApplicationVersion ?? '').slice(0, 32),
    ...(secret ? { p_secret: secret } : {}),
    // The build number (CFBundleVersion), so the admin Overview can count people on a build below the minimum.
    ...(build !== null ? { p_app_build: build } : {}),
    // Android only, so the iPhone's call stays exactly what the server has always had (platform defaults to ios).
    ...(Platform.OS === 'android' ? { p_platform: 'android' } : {}),
  });
  // The code travels with the error: error tracking sends it (never the message, which can quote a row value).
  if (error) throw Object.assign(new Error(registerErrorMessage(error, secret !== null)), { code: error.code });
  currentToken = clean;
}

/** Registers this phone for the signed-in user (moving the token from an earlier account on this phone). Only when allowed. */
export async function registerDevice(): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  let permission: PushPermission | undefined;
  try {
    permission = await osPermission();
    if (permission !== 'granted') return pushStatus(permission, false);
    // A string on both platforms: hex on iOS, the FCM registration token on Android (typed any by expo-notifications).
    const data: unknown = (await Notifications.getDevicePushTokenAsync()).data;
    if (typeof data === 'string' && data) await register(data);
    pushStatus(permission, currentToken !== null);
  } catch (e) {
    warn('register')(e);
    pushStatus(permission ?? 'unknown', false);
  }
}

/** iOS can hand out a new token at any time: register it. Returns an unsubscribe function. */
export function onTokenChanged(): () => void {
  const sub = Notifications.addPushTokenListener((t) => {
    if (typeof t.data === 'string' && t.data) register(t.data).catch(warn('register new token'));
  });
  return () => sub.remove();
}

/** Removes this phone from the signed-in user's devices, giving up after timeoutMs. Never throws. */
export async function unregisterDevice(timeoutMs = 3000): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  const work = (async () => {
    const token: unknown = currentToken ?? (await Notifications.getDevicePushTokenAsync()).data;
    if (typeof token !== 'string' || !token) return;
    const { error } = await supabase.rpc('unregister_push_device', { p_token: cleanToken(token) });
    if (error) throw new Error(error.message);
    currentToken = null;
  })().catch(warn('unregister'));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
}

function dataOf(r: Notifications.NotificationResponse): Record<string, unknown> | null {
  const { content, trigger } = r.notification.request;
  // iOS: the APNs userInfo (payload). Android: the FCM message's data (remoteMessage.data), e.g. a tap from killed.
  const payload =
    trigger && 'type' in trigger && trigger.type === 'push' ? (trigger.payload ?? trigger.remoteMessage?.data) : undefined;
  return pushDataOf(content.data, payload);
}

/** A push that arrived while the app is open (e.g. to read unread counts again). */
export function onPushReceived(seen: () => void): () => void {
  const sub = Notifications.addNotificationReceivedListener(() => seen());
  return () => sub.remove();
}

/**
 * Calls open with the data of a tapped push notification (not the local still-training reminder: that one is
 * log-notifications'). Also covers the tap that launched the app from closed, read once and then cleared.
 * Returns an unsubscribe function.
 */
export function onPushTapped(open: (data: Record<string, unknown>) => void): () => void {
  let active = true;
  const ours = (d: Record<string, unknown> | null): d is Record<string, unknown> =>
    d !== null && d.kind !== 'reminder' && typeof d.route === 'string';
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const d = dataOf(r);
    if (!ours(d)) return;
    Notifications.clearLastNotificationResponseAsync().catch(warn('clear last response'));
    open(d);
  });
  Notifications.getLastNotificationResponseAsync()
    .then(async (r) => {
      const d = r ? dataOf(r) : null;
      if (!ours(d)) return;
      await Notifications.clearLastNotificationResponseAsync();
      if (active) open(d);
    })
    .catch(warn('last response'));
  return () => {
    active = false;
    sub.remove();
  };
}

/**
 * Sets the app-icon badge. Never skipped as unchanged: a push sets the badge from the server while the app is in the
 * background, so the app's last value says nothing about what the icon shows now.
 */
export function setBadge(n: number): void {
  Notifications.setBadgeCountAsync(n).catch(warn('badge'));
}
