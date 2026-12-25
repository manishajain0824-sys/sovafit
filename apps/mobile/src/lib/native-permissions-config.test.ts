import type { ConfigContext } from 'expo/config';
import { describe, expect, it, vi } from 'vitest';
import appConfig from '../../app.config';
import appJson from '../../app.json';
import { APPLE_HEALTH_METRICS, type AppleHealthMetric } from './apple-health-logic';

vi.spyOn(console, 'warn').mockImplementation(() => undefined);

// Words the Health text must contain for each metric. A new metric has no entry here, so this file stops compiling.
const WORDS: Record<AppleHealthMetric, string> = {
  weight_kg: 'weight',
  body_fat_pct: 'body fat',
  vo2_max: 'VO2 max',
  resting_hr_bpm: 'resting heart rate',
  waist_cm: 'waist',
  steps_count: 'steps',
  sleep_hours: 'sleep',
  resp_rate_bpm: 'breathing rate',
  lean_mass_kg: 'lean body mass',
  hrv_ms: 'heart rate variability',
};

const plugins = appJson.expo.plugins as unknown[];
const options = (name: string) => plugins.flatMap((p) => (Array.isArray(p) && p[0] === name ? [p[1] as Record<string, string>] : []));

describe('Health permission text (app.json)', () => {
  const text = options('@kingstinct/react-native-healthkit')[0]?.NSHealthShareUsageDescription ?? '';
  it('names every Apple Health metric the app reads', () => {
    for (const metric of APPLE_HEALTH_METRICS) {
      expect(text, metric).toContain(WORDS[metric]);
    }
  });
});

describe('camera permission text (app.json)', () => {
  it('mentions nutrition labels in both the expo-camera and image-picker entries', () => {
    const camera = plugins.flatMap((p) => (Array.isArray(p) ? [p[1] as Record<string, string>] : [])).filter((o) => o?.cameraPermission);
    expect(camera).toHaveLength(2);
    for (const o of camera) expect(o.cameraPermission).toContain('read nutrition labels');
  });
});

describe('associated domains (app.config.ts)', () => {
  const built = appConfig({ config: { name: 'Sovafit', slug: 'sovafit', ios: { bundleIdentifier: 'app.caltracker.client' } } } as unknown as ConfigContext);
  const domains = built.ios?.associatedDomains ?? [];
  it('keeps the applinks entries, then webcredentials for sovafit.app and coach.sovafit.app in that order', () => {
    const applinks = domains.filter((d) => d.startsWith('applinks:'));
    expect(domains.slice(0, applinks.length)).toEqual(applinks);
    expect(applinks.length).toBeGreaterThan(0);
    expect(domains.slice(applinks.length)).toEqual(['webcredentials:sovafit.app', 'webcredentials:coach.sovafit.app']);
  });
  it('has no staging host for webcredentials', () => {
    expect(domains.filter((d) => d.startsWith('webcredentials:') && d.includes('staging'))).toEqual([]);
  });
});
