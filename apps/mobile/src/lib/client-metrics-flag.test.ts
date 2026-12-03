import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));

const { CLIENT_METRICS_EVERYONE, clientMetricsOn } = await import('./client-metrics-flag');

describe('client metrics switch', () => {
  it('ships to every client (CLIENT_METRICS_EVERYONE is on, 3 Dec 2026)', () => {
    expect(CLIENT_METRICS_EVERYONE).toBe(true);
  });
  it('every client gets the new Metrics screen now, internal or not', () => {
    expect(clientMetricsOn({ everyone: CLIENT_METRICS_EVERYONE, internal: true })).toBe(true);
    expect(clientMetricsOn({ everyone: CLIENT_METRICS_EVERYONE, internal: false })).toBe(true);
  });
  it('switched off again: only internal accounts get it; every other client keeps the old one', () => {
    expect(clientMetricsOn({ everyone: false, internal: true })).toBe(true);
    expect(clientMetricsOn({ everyone: false, internal: false })).toBe(false);
  });
  it('rolled out to everyone: every client gets it, internal or not', () => {
    expect(clientMetricsOn({ everyone: true, internal: false })).toBe(true);
    expect(clientMetricsOn({ everyone: true, internal: true })).toBe(true);
  });
});
