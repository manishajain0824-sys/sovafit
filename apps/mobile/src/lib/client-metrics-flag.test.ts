import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));

const { CLIENT_METRICS_EVERYONE, clientMetricsOn } = await import('./client-metrics-flag');

describe('client metrics switch', () => {
  it('ships to internal accounts only (CLIENT_METRICS_EVERYONE is off)', () => {
    expect(CLIENT_METRICS_EVERYONE).toBe(false);
  });
  it('an internal account gets the new Metrics screen; every other client keeps the old one', () => {
    expect(clientMetricsOn({ everyone: CLIENT_METRICS_EVERYONE, internal: true })).toBe(true);
    expect(clientMetricsOn({ everyone: CLIENT_METRICS_EVERYONE, internal: false })).toBe(false);
  });
  it('rolled out to everyone: every client gets it, internal or not', () => {
    expect(clientMetricsOn({ everyone: true, internal: false })).toBe(true);
    expect(clientMetricsOn({ everyone: true, internal: true })).toBe(true);
  });
});
