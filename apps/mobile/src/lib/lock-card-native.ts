// The lock-screen workout card's native side (modules/lock-card, iOS only). Every call is safe anywhere: on Android,
// in tests, or on a build without the module it does nothing.
import { requireOptionalNativeModule, type EventSubscription } from 'expo';
import { Platform } from 'react-native';

type LockCardNative = {
  isEnabled(): boolean;
  hasButtons(): boolean;
  show(planJSON: string): Promise<void>;
  end(): Promise<void>;
  pendingTicks(): string;
  clearTicks(ids: string[]): void;
  addListener(event: 'onTick', listener: () => void): EventSubscription;
};

const native: LockCardNative | null = Platform.OS === 'ios' ? requireOptionalNativeModule<LockCardNative>('LockCard') : null;

export const lockCardNative = {
  available: native !== null,
  /** Live Activities are on for CalTracker (iPhone Settings > CalTracker > Live Activities). */
  isEnabled: (): boolean => {
    try {
      return native?.isEnabled() ?? false;
    } catch {
      return false;
    }
  },
  show: async (planJSON: string): Promise<void> => {
    await native?.show(planJSON).catch(() => undefined);
  },
  end: async (): Promise<void> => {
    await native?.end().catch(() => undefined);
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
  /** A ✓ was tapped while the app runs. */
  onTick: (listener: () => void): (() => void) => {
    const sub = native?.addListener('onTick', listener);
    return () => sub?.remove();
  },
};
