// The phone's health app behind one interface: Apple Health on iPhone, Health Connect on Android. The sync
// (apple-health-sync.ts), Settings › Connections and the Metrics "Connect" row use this, so both platforms import the
// same readings in the same way; only the calls and the words differ. iPhone wording is exactly what it was.
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { DeviceMetricSource } from '@caltracker/shared';
import { APPLE_HEALTH_METRICS, APPLE_HEALTH_NOTES, ASK_FAILED, type AppleHealthMetric, type HealthRead } from './apple-health-logic';
import { appleHealthAvailable, askAppleHealth, readAppleHealth } from './apple-health';
import { HEALTH_CONNECT_METRICS, HEALTH_CONNECT_NOTES, onlyHealthConnectTypes, type HealthConnectStatus } from './health-connect-logic';
import {
  HEALTH_CONNECT_PLAY_URL,
  askHealthConnect,
  healthConnectAvailable,
  healthConnectStatus,
  openHealthConnect,
  readHealthConnect,
} from './health-connect';

export interface HealthSource {
  /** The body_metrics source the readings are saved under. */
  id: DeviceMetricSource;
  /** "Apple Health" / "Health Connect". */
  name: string;
  /** The metrics this health app can bring, in switch order. */
  metrics: readonly AppleHealthMetric[];
  /** Notes under the switches. */
  notes: Partial<Record<AppleHealthMetric, string>>;
  /** Where the phone keeps the import's state (the iPhone key never changes, so a connected iPhone stays connected). */
  storageName: string;
  /** Under Continue: who asks next. */
  askNext: string;
  /** A failed or refused prompt. */
  askFailed: string;
  /** "Nothing came in yet" help, and the button that opens where access is allowed. */
  noData: string;
  openSettingsLabel: string;
  /** Switches with what this app can't bring turned off. */
  supported: (types: Record<AppleHealthMetric, boolean>) => Record<AppleHealthMetric, boolean>;
  available: () => boolean;
  ask: (metrics: readonly AppleHealthMetric[]) => Promise<boolean>;
  read: (metric: AppleHealthMetric, anchor: string | undefined) => Promise<HealthRead>;
  /** Opens where access is allowed or removed; null when that is the phone's Settings app (Linking.openSettings). */
  openSettings: (() => void) | null;
  /** Ready to connect, or the health app must be installed or updated first (Health Connect on Android 9–13). */
  status: () => Promise<HealthConnectStatus>;
  /** Where to get the health app, or null. */
  installUrl: string | null;
}

const appleHealth: HealthSource = {
  id: 'apple_health',
  name: 'Apple Health',
  metrics: APPLE_HEALTH_METRICS,
  notes: APPLE_HEALTH_NOTES,
  storageName: 'appleHealth',
  askNext: 'Next, iPhone asks you to allow access.',
  askFailed: ASK_FAILED,
  noData:
    'Nothing came in from Apple Health yet. If you didn’t allow access, open iPhone Settings › Health › Data Access & Devices › Sovafit and turn on the numbers you want.',
  openSettingsLabel: 'Open iPhone Settings',
  supported: (types) => types,
  available: appleHealthAvailable,
  ask: askAppleHealth,
  read: (metric, anchor) => readAppleHealth(metric, anchor),
  openSettings: null,
  status: () => Promise.resolve('ready'),
  installUrl: null,
};

const healthConnect: HealthSource = {
  id: 'health_connect',
  name: 'Health Connect',
  metrics: HEALTH_CONNECT_METRICS,
  notes: HEALTH_CONNECT_NOTES,
  storageName: 'healthConnect',
  askNext: 'Next, Health Connect asks you to allow access.',
  askFailed: 'Health Connect didn’t allow access. Open Health Connect › App permissions › Sovafit to allow it, then try again.',
  noData:
    'Nothing came in from Health Connect yet. If you didn’t allow access, open Health Connect › App permissions › Sovafit and turn on the numbers you want.',
  openSettingsLabel: 'Open Health Connect',
  supported: onlyHealthConnectTypes,
  available: healthConnectAvailable,
  ask: askHealthConnect,
  read: (metric, anchor) => readHealthConnect(metric, anchor),
  openSettings: openHealthConnect,
  status: healthConnectStatus,
  installUrl: HEALTH_CONNECT_PLAY_URL,
};

/**
 * The health app's status for the Connect screen, checked again each time the app comes back to the front (after
 * installing Health Connect from Google Play). Null until known.
 */
export function useHealthStatus(): HealthConnectStatus | null {
  const [status, setStatus] = useState<HealthConnectStatus | null>(null);
  useEffect(() => {
    let live = true;
    const check = () => void HEALTH.status().then((s) => live && setStatus(s));
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return status;
}

/** This phone's health app. */
export const HEALTH: HealthSource = Platform.OS === 'android' ? healthConnect : appleHealth;
