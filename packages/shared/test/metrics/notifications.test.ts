import { describe, expect, it } from 'vitest';
import { customMetricDefinition } from '../../src/metrics/catalogue';
import { coachNotificationLine, notificationWhen, unreadClientIds } from '../../src/metrics/notifications';

const hipsDef = customMetricDefinition({
  id: 'hips', name: 'Hips', kind: 'length', unit_label: 'cm', min: 1, max: 300, decimals: 1, archived_at: null, client_id: 'a1',
});
const now = new Date('2026-12-02T12:00:00Z');

describe('coachNotificationLine', () => {
  it('"<First> logged <Metric> <value>" and "<First> changed <Metric> to <value>" in the viewer\'s units', () => {
    expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: 'Maya', metric: hipsDef, value: 97.03 }, 'lb')).toBe('Maya logged Hips 38.2 in');
    expect(coachNotificationLine({ kind: 'metric_changed', clientFirstName: 'Maya', metric: hipsDef, value: 97.54 }, 'lb')).toBe('Maya changed Hips to 38.4 in');
    expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: 'Leo', metric: 'weight_kg', value: 82.736 }, 'lb')).toBe('Leo logged Weight 182.4 lb');
  });
  it('keeps metric units for a kg viewer', () => {
    expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: 'Maya', metric: hipsDef, value: 97.03 }, 'kg')).toBe('Maya logged Hips 97.0 cm');
    expect(coachNotificationLine({ kind: 'metric_changed', clientFirstName: 'Leo', metric: 'weight_kg', value: 82.736 }, 'kg')).toBe('Leo changed Weight to 82.7 kg');
  });
  it('trims the name and says "A client" when it is blank', () => {
    expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: '  Maya ', metric: 'weight_kg', value: 80 }, 'kg')).toBe('Maya logged Weight 80.0 kg');
    expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: '   ', metric: 'weight_kg', value: 80 }, 'kg')).toBe('A client logged Weight 80.0 kg');
  });
});

describe('notificationWhen', () => {
  it('"Just now", minutes, hours, "Yesterday", then the day', () => {
    expect(notificationWhen('2026-12-02T11:59:30Z', now)).toBe('Just now');
    expect(notificationWhen('2026-12-02T11:55:00Z', now)).toBe('5m ago');
    expect(notificationWhen('2026-12-02T10:00:00Z', now)).toBe('2h ago');
    expect(notificationWhen('2026-12-01T12:00:01Z', now)).toBe('23h ago');
    expect(notificationWhen('2026-12-01T10:00:00Z', now)).toBe('Yesterday');
    expect(notificationWhen('2026-11-27T10:30:00Z', now)).toBe('Fri 27 Nov');
    expect(notificationWhen('2025-11-27T10:30:00Z', now)).toBe('Thu 27 Nov 2025');
  });
  it('says "Just now" for a time slightly ahead of the clock', () => {
    expect(notificationWhen('2026-12-02T12:00:05Z', now)).toBe('Just now');
  });
});

describe('unreadClientIds', () => {
  it('the clients with any unread notification', () => {
    expect([...unreadClientIds([{ client_id: 'a', read_at: null }, { client_id: 'b', read_at: 'x' }])]).toEqual(['a']);
    expect([...unreadClientIds([{ client_id: 'a', read_at: null }, { client_id: 'a', read_at: null }, { client_id: 'b', read_at: 'x' }, { client_id: 'b', read_at: null }])]).toEqual(['a', 'b']);
    expect(unreadClientIds([]).size).toBe(0);
  });
});
