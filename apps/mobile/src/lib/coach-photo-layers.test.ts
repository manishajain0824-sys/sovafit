import { describe, expect, it } from 'vitest';
import { coachPairOk, initialSlot, onCoachError, onCoachLoad, onLibraryError, slotLayers } from './coach-photo-layers';

const open = (coachUri?: string, libraryUri?: string) => ({ ...initialSlot, coachUri, libraryUri });

describe('slotLayers', () => {
  it('while the coach picture loads: library visible, coach mounted but hidden', () => {
    expect(slotLayers(open('c1', 'lib'))).toEqual({ showLibrary: true, showPlaceholder: false, mountCoach: true, coachVisible: false });
  });
  it('once loaded: the coach picture shows, the library one is gone', () => {
    expect(slotLayers(onCoachLoad(open('c1', 'lib')))).toEqual({ showLibrary: false, showPlaceholder: false, mountCoach: true, coachVisible: true });
  });
  it('failed: the library picture stays, the coach one is dropped', () => {
    expect(slotLayers(onCoachError(open('c1', 'lib'), 'c1'))).toEqual({ showLibrary: true, showPlaceholder: false, mountCoach: false, coachVisible: false });
  });
  it('loaded, then the renewed link fails: never blank (library, or the placeholder)', () => {
    const loaded = onCoachLoad(open('c1', 'lib'));
    const failed = onCoachError({ ...loaded, coachUri: 'c2' }, 'c2');
    expect(slotLayers(failed)).toEqual({ showLibrary: true, showPlaceholder: false, mountCoach: false, coachVisible: false });
    const noLib = onCoachError({ ...onCoachLoad(open('c1')), coachUri: 'c2' }, 'c2');
    expect(slotLayers(noLib)).toEqual({ showLibrary: false, showPlaceholder: true, mountCoach: false, coachVisible: false });
  });
  it('a renewed link after a failure is tried again, library shown until it loads', () => {
    const failed = onCoachError(open('c1', 'lib'), 'c1');
    expect(slotLayers({ ...failed, coachUri: 'c2' })).toEqual({ showLibrary: true, showPlaceholder: false, mountCoach: true, coachVisible: false });
  });
  it('a renewed link while loaded keeps the loaded picture on show', () => {
    const loaded = onCoachLoad(open('c1', 'lib'));
    expect(slotLayers({ ...loaded, coachUri: 'c2' }).coachVisible).toBe(true);
  });
  it('no library picture: placeholder until the coach picture has loaded, and if it fails', () => {
    expect(slotLayers(open('c1')).showPlaceholder).toBe(true);
    expect(slotLayers(onCoachLoad(open('c1'))).showPlaceholder).toBe(false);
    expect(slotLayers(onCoachError(open('c1'), 'c1')).showPlaceholder).toBe(true);
  });
  it('a library picture that fails leaves the placeholder', () => {
    expect(slotLayers(onLibraryError(open(undefined, 'lib'))).showPlaceholder).toBe(true);
  });
});

describe('coachPairOk', () => {
  it('uses the coach pair only when there is one and neither link has failed', () => {
    expect(coachPairOk(['a', 'b'], [])).toBe(true);
    expect(coachPairOk(['a', 'b'], ['b'])).toBe(false);
    expect(coachPairOk(['a', undefined], [])).toBe(false);
    expect(coachPairOk([], [])).toBe(false);
    expect(coachPairOk(['a2', 'b'], ['a'])).toBe(true); // a renewed link is tried again
  });
});
