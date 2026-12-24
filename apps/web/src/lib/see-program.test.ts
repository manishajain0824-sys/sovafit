import { describe, expect, it } from 'vitest';
import { shownProgram } from './see-program';

const today = '2026-12-24';
const past = { id: 'past', startDate: '2026-10-05', endDate: '2026-11-01' };
const older = { id: 'older', startDate: '2026-09-07', endDate: '2026-10-04' };
const running = { id: 'running', startDate: '2026-12-07', endDate: '2027-01-03' };
const newer = { id: 'newer', startDate: '2026-12-21', endDate: '2027-01-17' };
const soon = { id: 'soon', startDate: '2027-01-04', endDate: '2027-01-31' };
const later = { id: 'later', startDate: '2027-02-01', endDate: '2027-02-28' };

describe('shownProgram', () => {
  it('none on the calendar: no button', () => {
    expect(shownProgram([], today)).toBeNull();
  });

  it('the one running today, whatever the order', () => {
    expect(shownProgram([past, later, running, soon], today)).toBe(running);
  });

  it('several running: the latest to start', () => {
    expect(shownProgram([newer, running], today)).toBe(newer);
    expect(shownProgram([running, newer], today)).toBe(newer);
  });

  it('counts its first and last day as running', () => {
    expect(shownProgram([past, running], '2026-12-07')).toBe(running);
    expect(shownProgram([soon, running], '2027-01-03')).toBe(running);
  });

  it('none running: the next to start', () => {
    expect(shownProgram([past, later, soon], today)).toBe(soon);
  });

  it('all over: the last to end', () => {
    expect(shownProgram([older, past], today)).toBe(past);
  });
});
