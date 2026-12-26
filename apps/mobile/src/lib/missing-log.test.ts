import { describe, expect, it } from 'vitest';
import { missingLogStep, shouldLookUpMissingLog } from './missing-log';

describe('the logging screen without an open copy on this phone', () => {
  it('a workout finished on the server opens its summary, never a dead end', () => {
    expect(missingLogStep(false, { kind: 'found', status: 'completed' })).toBe('summary');
  });

  it('a workout finished on this phone opens its summary without asking the server (it may not have uploaded yet)', () => {
    expect(missingLogStep(true, { kind: 'loading' })).toBe('summary');
    expect(missingLogStep(true, { kind: 'failed' })).toBe('summary');
    // The server still holds the older, in-progress copy: no take-over of a workout already finished here.
    expect(missingLogStep(true, { kind: 'found', status: 'in_progress' })).toBe('summary');
  });

  it('a workout still going elsewhere is taken over, as Continue does', () => {
    expect(missingLogStep(false, { kind: 'found', status: 'in_progress' })).toBe('takeover');
  });

  it('a discarded or unknown workout leaves the screen', () => {
    expect(missingLogStep(false, { kind: 'found', status: 'discarded' })).toBe('leave');
    expect(missingLogStep(false, { kind: 'found', status: null })).toBe('leave');
  });

  it('with no signal it says so instead of guessing', () => {
    expect(missingLogStep(false, { kind: 'failed' })).toBe('offline');
  });

  it('waits while the server is asked', () => {
    expect(missingLogStep(false, { kind: 'loading' })).toBe('wait');
  });
});

describe('when the logging screen asks the server', () => {
  it('asks when it opened without a copy (a reminder tapped after the workout was finished)', () => {
    expect(shouldLookUpMissingLog({ hadCopyHere: false, cameBack: false })).toBe(true);
  });

  it('stays out of the way while its own Finish or Discard is leaving (no second navigation)', () => {
    expect(shouldLookUpMissingLog({ hadCopyHere: true, cameBack: false })).toBe(false);
  });

  it('asks when the client comes back to a screen whose workout ended meanwhile', () => {
    expect(shouldLookUpMissingLog({ hadCopyHere: true, cameBack: true })).toBe(true);
  });
});
