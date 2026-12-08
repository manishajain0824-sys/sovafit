// The lock-screen workout card's native side: modules/lock-card on iOS, an ongoing notification on Android
// (workout-notification.ts, JS only). Every call is safe anywhere: in tests, or on a build without the module, it does
// nothing.
import { requireOptionalNativeModule, type EventSubscription } from 'expo';
import { Platform } from 'react-native';
import { reportError } from './error-reporting';
import { workoutNotificationNative } from './workout-notification';

type LockCardNative = {
  isSupported(): boolean;
  isEnabled(): boolean;
  hasButtons(): boolean;
  show(planJSON: string): Promise<void>;
  end(): Promise<void>;
  pendingTicks(): string;
  clearTicks(ids: string[]): void;
  addListener(event: 'onTick', listener: () => void): EventSubscription;
};

const native: LockCardNative | null =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<LockCardNative>('LockCard')
    : Platform.OS === 'android'
      ? workoutNotificationNative
      : null;
// Android: listen for "✓ Log set" and read the waiting ticks from the start (iOS keeps them in Swift).
if (Platform.OS === 'android') workoutNotificationNative.start();

/** Where a tap on the card opens (Android; the iPhone card opens its link itself). */
export type LockCardOpenTarget = { pathname: '/log/[id]'; params: Record<string, string> };

export const lockCardNative = {
  available: native !== null,
  /** This device can show the card at all: an iPhone on iOS 16.2 or later (not iPad). */
  isSupported: (): boolean => {
    try {
      return native?.isSupported() ?? false;
    } catch {
      return false;
    }
  },
  /** Live Activities are on for CalTracker (iPhone Settings > CalTracker > Live Activities). */
  isEnabled: (): boolean => {
    try {
      return native?.isEnabled() ?? false;
    } catch {
      return false;
    }
  },
  /** True once Swift has saved the plan and drawn it (false: no module, or it failed). */
  show: async (planJSON: string): Promise<boolean> => {
    if (!native) return false;
    try {
      await native.show(planJSON);
      return true;
    } catch (e) {
      reportError('live-activity', e, { step: 'show' });
      return false;
    }
  },
  end: async (): Promise<void> => {
    await native?.end().catch((e: unknown) => reportError('live-activity', e, { step: 'end' }));
  },
  /** The ✓ taps waiting to be applied, as Swift saved them (JSON). */
  pendingTicks: (): string => {
    try {
      return native?.pendingTicks() ?? '[]';
    } catch {
      return '[]';
    }
  },
  clearTicks: (ids: string[]): void => {
    if (ids.length === 0) return;
    try {
      native?.clearTicks(ids);
    } catch {
      // the queue only ever holds ticks already applied, or applied again harmlessly
    }
  },
  /** Android: the notification was tapped (also the tap that opened the app). The iPhone card opens its own link. */
  onOpen: (listener: (target: LockCardOpenTarget) => void): (() => void) =>
    Platform.OS === 'android' ? workoutNotificationNative.onOpen(listener) : () => undefined,
  /** A ✓ was tapped while the app runs. */
  onTick: (listener: () => void): (() => void) => {
    const sub = native?.addListener('onTick', listener);
    return () => sub?.remove();
  },
};
