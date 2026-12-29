import { describe, expect, it } from 'vitest';
import { actOnMissingLog, endedHere, missingLogStep, shouldLookUpMissingLog, type MissingLogNav } from './missing-log';

const fresh = { ended: null, hadCopyHere: false, focused: true } as const;
const lostIt = { ended: null, hadCopyHere: true, focused: true } as const;

describe('the logging screen without an open copy on this phone', () => {
  it('a workout finished on the server opens its summary, never a dead end', () => {
    expect(missingLogStep(fresh, { kind: 'found', status: 'completed' })).toBe('summary');
    expect(missingLogStep(lostIt, { kind: 'found', status: 'completed' })).toBe('summary');
  });

  it('a workout finished on this phone opens its summary without asking the server (it may not have uploaded yet)', () => {
    const here = { ended: 'finished', hadCopyHere: true, focused: true } as const;
    expect(missingLogStep(here, { kind: 'loading' })).toBe('summary');
    expect(missingLogStep(here, { kind: 'failed' })).toBe('summary');
    // The server still holds the older, in-progress copy: no take-over of a workout already finished here.
    expect(missingLogStep(here, { kind: 'found', status: 'in_progress' })).toBe('summary');
  });

  it('a workout still going elsewhere is taken over when the client opened this screen for it, as Continue does', () => {
    expect(missingLogStep(fresh, { kind: 'found', status: 'in_progress' })).toBe('takeover');
  });

  it('a workout another phone took from this open screen is never taken back by itself (two phones would pull it from each other)', () => {
    expect(missingLogStep(lostIt, { kind: 'found', status: 'in_progress' })).toBe('elsewhere');
  });

  it('a discarded or unknown workout leaves the screen', () => {
    expect(missingLogStep(fresh, { kind: 'found', status: 'discarded' })).toBe('leave');
    expect(missingLogStep(fresh, { kind: 'found', status: null })).toBe('leave');
    expect(missingLogStep({ ended: 'discarded', hadCopyHere: true, focused: true }, { kind: 'loading' })).toBe('leave');
  });

  it('with no signal it says so instead of guessing', () => {
    expect(missingLogStep(fresh, { kind: 'failed' })).toBe('offline');
    expect(missingLogStep(lostIt, { kind: 'failed' })).toBe('offline');
  });

  it('waits while the server is asked', () => {
    expect(missingLogStep(fresh, { kind: 'loading' })).toBe('wait');
  });

  it('under another screen (a chat opened over it) it does nothing: a navigation would move the screen on top', () => {
    const under = { hadCopyHere: true, focused: false } as const;
    expect(missingLogStep({ ...under, ended: 'finished' }, { kind: 'loading' })).toBe('wait');
    expect(missingLogStep({ ...under, ended: 'discarded' }, { kind: 'loading' })).toBe('wait');
    expect(missingLogStep({ ...under, ended: null }, { kind: 'found', status: 'completed' })).toBe('wait');
    expect(missingLogStep({ ...under, ended: null }, { kind: 'found', status: null })).toBe('wait');
    // Back on it: it goes on.
    expect(missingLogStep({ ...under, focused: true, ended: 'finished' }, { kind: 'loading' })).toBe('summary');
  });
});

describe('what this phone itself knows about the end of a workout', () => {
  const none = { local: null, finishedLog: null, pending: [] };

  it('its own copy, finished by the app after 3 hours in the background, counts as finished here', () => {
    expect(endedHere('L1', { ...none, local: { id: 'L1', status: 'completed' } })).toBe('finished');
  });

  it('the workout last finished here, and one still waiting to upload as finished, count too', () => {
    expect(endedHere('L1', { ...none, finishedLog: { id: 'L1', status: 'completed' } })).toBe('finished');
    expect(endedHere('L1', { ...none, pending: [{ id: 'L1', status: 'completed' }] })).toBe('finished');
  });

  it('another workout says nothing about this one', () => {
    expect(endedHere('L1', { local: { id: 'L2', status: 'completed' }, finishedLog: { id: 'L2', status: 'completed' }, pending: [{ id: 'L2', status: 'completed' }] })).toBeNull();
    expect(endedHere('L1', { ...none, pending: [{ id: 'L1', status: 'in_progress' }] })).toBeNull();
    expect(endedHere(undefined, none)).toBeNull();
  });

  it('a copy discarded here is discarded', () => {
    expect(endedHere('L1', { ...none, local: { id: 'L1', status: 'discarded' } })).toBe('discarded');
  });
});

describe('when the logging screen looks at all', () => {
  it('looks when it opened without a copy (a reminder tapped after the workout was finished)', () => {
    expect(shouldLookUpMissingLog({ leavingHere: false })).toBe(true);
  });

  it('stays out of the way only while its own Finish or Discard is leaving (no second navigation)', () => {
    expect(shouldLookUpMissingLog({ leavingHere: true })).toBe(false);
  });
});

describe('the dead end is gone: a logging screen left open while its workout ends', () => {
  // The screen had the workout open the whole time and never left: the old rule kept it on "isn't open on this phone".
  it('3 hours in the background: the app finishes it, uploads it and clears the copy: its summary opens', () => {
    expect(shouldLookUpMissingLog({ leavingHere: false })).toBe(true);
    // While the finished copy is still on the phone:
    const beforeUpload = endedHere('L1', { local: { id: 'L1', status: 'completed' }, finishedLog: null, pending: [] });
    expect(missingLogStep({ ended: beforeUpload, hadCopyHere: true, focused: true }, { kind: 'loading' })).toBe('summary');
    // After the upload cleared it, with nothing remembered on the phone: the server says finished.
    const afterUpload = endedHere('L1', { local: null, finishedLog: null, pending: [] });
    expect(missingLogStep({ ended: afterUpload, hadCopyHere: true, focused: true }, { kind: 'found', status: 'completed' })).toBe('summary');
  });

  it('finished on another phone: its summary opens here too', () => {
    expect(missingLogStep(lostIt, { kind: 'found', status: 'completed' })).toBe('summary');
  });
});

describe('carrying a step out', () => {
  /** A fake screen: counts each navigation. `calls` = [back, toSummary, toLogger, failed]; `count.notOpened` apart. */
  const nav = (over: Partial<Pick<MissingLogNav, 'takeOver' | 'finishedBy'>> = {}) => {
    const count = { back: 0, toSummary: 0, failed: 0, takeOver: 0, notOpened: 0 };
    const loggers: string[] = [];
    const run: MissingLogNav = {
      back: () => void count.back++,
      toSummary: () => void count.toSummary++,
      toLogger: (id) => void loggers.push(id),
      takeOver: () => {
        count.takeOver++;
        return (over.takeOver ?? (() => Promise.resolve({ id: 'L1' })))();
      },
      finishedBy: over.finishedBy ?? (() => null),
      failed: () => void count.failed++,
      notOpened: () => void count.notOpened++,
    };
    return { run, count, loggers };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const calls = (n: ReturnType<typeof nav>) => [n.count.back, n.count.toSummary, n.loggers.length, n.count.failed];

  it('finished: opens the summary, once, and nothing else', () => {
    const n = nav();
    actOnMissingLog('summary', 'L1', n.run);
    expect(calls(n)).toEqual([0, 1, 0, 0]);
    expect(n.count.takeOver).toBe(0);
  });

  it('discarded or unknown: goes back', () => {
    const n = nav();
    actOnMissingLog('leave', 'L1', n.run);
    expect(calls(n)).toEqual([1, 0, 0, 0]);
  });

  it('waiting, no signal, or open on another phone: stays where it is', () => {
    for (const step of ['wait', 'offline', 'elsewhere'] as const) {
      const n = nav();
      actOnMissingLog(step, 'L1', n.run);
      expect(calls(n)).toEqual([0, 0, 0, 0]);
      expect(n.count.takeOver).toBe(0);
    }
  });

  it('take-over of this workout: stays on this screen (its pages show by themselves)', async () => {
    const n = nav();
    actOnMissingLog('takeover', 'L1', n.run);
    await settle();
    expect(n.count.takeOver).toBe(1);
    expect(calls(n)).toEqual([0, 0, 0, 0]);
  });

  it('take-over answers with this workout but the screen is still waiting: it is told, so it can show a way out', async () => {
    // The coach still holds it (one "who is logging" check failed): the take-over hands back the coach's log, the
    // pages never show here, and without this the spinner would stay with no Back.
    const n = nav();
    actOnMissingLog('takeover', 'L1', n.run);
    await settle();
    expect(n.count.notOpened).toBe(1);
    expect(missingLogStep({ ended: null, hadCopyHere: false, focused: true }, { kind: 'held' })).toBe('elsewhere');
    // The pages did show (the screen stopped waiting first): told nothing.
    const opened = nav();
    actOnMissingLog('takeover', 'L1', opened.run)();
    await settle();
    expect(opened.count.notOpened).toBe(0);
  });

  it('take-over finds another workout open instead: goes to that workout’s screen', async () => {
    const n = nav({ takeOver: () => Promise.resolve({ id: 'L2' }) });
    actOnMissingLog('takeover', 'L1', n.run);
    await settle();
    expect(n.loggers).toEqual(['L2']);
    expect(calls(n)).toEqual([0, 0, 1, 0]);
  });

  it('the take-over itself finished it (forgotten for too long): its summary', async () => {
    const n = nav({ takeOver: () => Promise.reject(new Error('nothing')), finishedBy: () => 'L1' });
    actOnMissingLog('takeover', 'L1', n.run);
    await settle();
    expect(calls(n)).toEqual([0, 1, 0, 0]);
  });

  it('a take-over that fails (no signal, ended elsewhere meanwhile) says so', async () => {
    const n = nav({ takeOver: () => Promise.reject(new Error('offline')) });
    actOnMissingLog('takeover', 'L1', n.run);
    await settle();
    expect(calls(n)).toEqual([0, 0, 0, 1]);
  });

  it('cancelled (the screen went away): a take-over still on its way navigates nowhere', async () => {
    for (const takeOver of [() => Promise.resolve({ id: 'L2' }), () => Promise.reject(new Error('offline'))]) {
      const n = nav({ takeOver });
      actOnMissingLog('takeover', 'L1', n.run)();
      await settle();
      expect(calls(n)).toEqual([0, 0, 0, 0]);
    }
  });
});
