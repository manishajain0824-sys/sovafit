import { describe, expect, it } from 'vitest';
import { customMetricDefinition } from '../../src/metrics/catalogue';
import {
  coachNotificationLine,
  foodNotesHref,
  foodNotesLine,
  handBackRequestHref,
  handBackRequestLine,
  highDayHref,
  highDayMissedLine,
  highDayMovedLine,
  notificationWhen,
  workoutSwappedHref,
  workoutSwappedLine,
} from '../../src/metrics/notifications';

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
  it('"Just now", minutes, hours, "Yesterday", then the day (UTC)', () => {
    expect(notificationWhen('2026-12-02T11:59:30Z', now, 'UTC')).toBe('Just now');
    expect(notificationWhen('2026-12-02T11:55:00Z', now, 'UTC')).toBe('5 minutes ago');
    expect(notificationWhen('2026-12-02T10:00:00Z', now, 'UTC')).toBe('2 hours ago');
    expect(notificationWhen('2026-12-01T12:00:01Z', now, 'UTC')).toBe('23 hours ago');
    expect(notificationWhen('2026-12-02T11:59:00Z', now, 'UTC')).toBe('1 minute ago');
    expect(notificationWhen('2026-12-02T11:00:00Z', now, 'UTC')).toBe('1 hour ago');
    expect(notificationWhen('2026-12-01T10:00:00Z', now, 'UTC')).toBe('Yesterday');
    expect(notificationWhen('2026-12-01T00:00:00Z', now, 'UTC')).toBe('Yesterday');
    expect(notificationWhen('2026-11-30T23:59:00Z', now, 'UTC')).toBe('Mon 30 Nov');
    expect(notificationWhen('2026-11-27T12:00:00Z', now, 'UTC')).toBe('Fri 27 Nov');
    expect(notificationWhen('2025-11-27T12:00:00Z', now, 'UTC')).toBe('Thu 27 Nov 2025');
  });
  it('"Yesterday" is the previous calendar day in the given zone', () => {
    // Auckland (UTC+13): now is 3 Dec 01:00; 1 Dec 23:00 is two days back, 2 Dec 00:30 is yesterday.
    expect(notificationWhen('2026-12-02T10:00:00Z', now, 'Pacific/Auckland')).toBe('2 hours ago');
    expect(notificationWhen('2026-12-01T10:00:00Z', now, 'Pacific/Auckland')).toBe('Tue 1 Dec');
    expect(notificationWhen('2026-12-01T11:30:00Z', now, 'Pacific/Auckland')).toBe('Yesterday');
    expect(notificationWhen('2026-11-27T12:00:00Z', now, 'Pacific/Auckland')).toBe('Sat 28 Nov');
  });
  it('says "Just now" for a time slightly ahead of the clock', () => {
    expect(notificationWhen('2026-12-02T12:00:05Z', now, 'UTC')).toBe('Just now');
  });
  it('returns an empty string for an invalid time', () => {
    expect(notificationWhen('not a date', now, 'UTC')).toBe('');
    expect(notificationWhen('', now)).toBe('');
  });
});

describe('hand back requests', () => {
  it('says who wants to log on their phone', () => {
    expect(handBackRequestLine('Parv')).toBe('Parv wants to log on their phone — Hand back');
    expect(handBackRequestLine('  ')).toBe('A client wants to log on their phone — Hand back');
  });
  it('opens the planned workout\'s logging page, else the log\'s live view', () => {
    expect(handBackRequestHref('c1', 'l1', 'w1')).toBe('/clients/c1/log/w1');
    expect(handBackRequestHref('c1', 'l1', null)).toBe('/clients/c1/logs/l1');
  });
});

describe('workout swaps', () => {
  it('names the planned workout and the one swapped to', () => {
    expect(workoutSwappedLine('Client A', 'Upper B – Pull', 'Zone 2 Cardio')).toBe('Client A swapped Upper B – Pull for Zone 2 Cardio');
  });
  it('falls back when a name or the planned workout is missing', () => {
    expect(workoutSwappedLine(' ', null, 'Zone 2 Cardio')).toBe('A client swapped today’s workout for Zone 2 Cardio');
    expect(workoutSwappedLine('Client A', '  ', ' ')).toBe('Client A swapped today’s workout for another workout');
  });
  it('leads to the client\'s Training tab', () => {
    expect(workoutSwappedHref('c1')).toBe('/clients/c1/training');
  });
});

describe('high day lines', () => {
  it('words a moved higher day neutrally', () => {
    expect(highDayMovedLine('Sam', '2026-12-14', '2026-12-16')).toBe('Sam moved a higher day from Mon 14 Dec to Wed 16 Dec');
    expect(highDayMovedLine(' ', '2026-12-14', '2026-12-16')).toBe('A client moved a higher day from Mon 14 Dec to Wed 16 Dec');
  });
  it('words a missed higher day as not logged, without blame', () => {
    expect(highDayMissedLine('Sam', '2026-12-16')).toBe('Sam had a higher day on Wed 16 Dec with nothing logged');
  });
  it('leads to the Nutrition tab', () => {
    expect(highDayHref('c1')).toBe('/clients/c1/nutrition');
  });
});

describe('food notes lines', () => {
  it('says "sent" the first time and "changed" after, with no diet or allergy detail', () => {
    expect(foodNotesLine('Maya', 'food_notes_sent')).toBe('Maya sent food notes');
    expect(foodNotesLine('Maya', 'food_notes_changed')).toBe('Maya changed their food notes');
    expect(foodNotesLine(' ', 'food_notes_sent')).toBe('A client sent food notes');
  });
  it('leads to the Nutrition tab, where Food notes is the first card', () => {
    expect(foodNotesHref('c1')).toBe('/clients/c1/nutrition');
  });
});
