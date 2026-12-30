import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Modal: 'Modal', Platform: { OS: 'ios' } }));
vi.mock('@/theme/restart-safety', () => ({ modalOpened: () => {}, modalClosed: () => {} }));
vi.mock('@/lib/open-sheets', async () => vi.importActual('../../lib/open-sheets'));

const { iosPresentationStyle } = await import('./app-modal');

describe('iosPresentationStyle', () => {
  it('shows a full-screen or unset iOS modal over the screen, so the root view stays in the window', () => {
    expect(iosPresentationStyle('ios', { presentationStyle: 'fullScreen' })).toBe('overFullScreen');
    expect(iosPresentationStyle('ios', {})).toBe('overFullScreen');
    expect(iosPresentationStyle('ios', { transparent: false })).toBe('overFullScreen');
  });
  it('leaves sheets, transparent modals and an explicit overFullScreen alone', () => {
    expect(iosPresentationStyle('ios', { presentationStyle: 'pageSheet' })).toBe('pageSheet');
    expect(iosPresentationStyle('ios', { presentationStyle: 'formSheet' })).toBe('formSheet');
    expect(iosPresentationStyle('ios', { presentationStyle: 'overFullScreen' })).toBe('overFullScreen');
    expect(iosPresentationStyle('ios', { transparent: true })).toBeUndefined();
    expect(iosPresentationStyle('ios', { transparent: true, presentationStyle: 'fullScreen' })).toBe('fullScreen');
  });
  it('keeps a real full-screen pop-up when asked (the dark viewer, for its clock colour)', () => {
    expect(iosPresentationStyle('ios', { presentationStyle: 'fullScreen', realFullScreen: true })).toBe('fullScreen');
    expect(iosPresentationStyle('ios', { presentationStyle: 'fullScreen', realFullScreen: false })).toBe('overFullScreen');
  });
  it('does not pass realFullScreen on to React Native, nor wrap the content, when opted out', () => {
    const src = readFileSync(join(__dirname, 'app-modal.tsx'), 'utf8');
    expect(src).toMatch(/Modal\(\{ realFullScreen, \.\.\.props \}: ModalProps\)/);
    expect(src).toMatch(/iosPresentationStyle\(Platform\.OS, \{ \.\.\.props, realFullScreen \}\)/);
  });
  it('is asked for by the dark viewer only', () => {
    expect(readFileSync(join(__dirname, 'dark-viewer.tsx'), 'utf8')).toMatch(/presentationStyle="fullScreen"\s+realFullScreen/);
    expect(readFileSync(join(__dirname, '../log-v2/big-timer-view.tsx'), 'utf8')).not.toContain('realFullScreen');
  });
  it('leaves Android alone', () => {
    expect(iosPresentationStyle('android', { presentationStyle: 'fullScreen' })).toBe('fullScreen');
    expect(iosPresentationStyle('android', {})).toBeUndefined();
  });
  it('keeps VoiceOver inside a modal it turned into overFullScreen, with no layout change', () => {
    const src = readFileSync(join(__dirname, 'app-modal.tsx'), 'utf8');
    expect(src).toMatch(/<View style=\{\{ flex: 1 \}\} accessibilityViewIsModal>/);
    expect(src).toMatch(/props\.presentationStyle !== 'overFullScreen'/);
  });
  it('is used by the Modal wrapper', () => {
    const src = readFileSync(join(__dirname, 'app-modal.tsx'), 'utf8');
    expect(src).toMatch(/presentationStyle = iosPresentationStyle\(Platform\.OS, \{ \.\.\.props, realFullScreen \}\)/);
  });
});
