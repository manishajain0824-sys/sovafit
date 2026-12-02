// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdScroll, moveInPlace, navigate, noteRouterRefresh } from './client-shell-nav';

const ID = '3f2b8c1e-5d4a-4b6f-9e21-0a7c6d5e4f3b';
const router = () => ({ push: vi.fn(), replace: vi.fn() });

let y = 0;
const scrollTo = vi.fn((_x: number | ScrollToOptions, top?: number) => {
  y = top ?? 0;
});
beforeEach(() => {
  scrollTo.mockClear();
  window.history.replaceState(null, '', `/clients/${ID}/training?view=2w`);
  y = 300;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
});
afterEach(() => vi.useRealTimers());

/** The router's leftover "scroll to the top" landing, as a scroll event. */
const jumpToTop = () => {
  y = 0;
  window.dispatchEvent(new Event('scroll'));
};

describe('client page moves in place', () => {
  it('another client page address: a history change only (push, or replace when asked), never the router', () => {
    const r = router();
    navigate(r, `/clients/${ID}/training?view=4w&from=2026-12-07`, { scroll: false });
    expect(window.location.pathname + window.location.search).toBe(`/clients/${ID}/training?view=4w&from=2026-12-07`);
    const length = window.history.length;
    navigate(r, `/clients/${ID}/forms/abc`, { replace: true });
    expect(window.history.length).toBe(length);
    expect(window.location.pathname).toBe(`/clients/${ID}/forms/abc`);
    expect(r.push).not.toHaveBeenCalled();
    expect(r.replace).not.toHaveBeenCalled();
  });

  it('anything else goes through the router as before (a program, a log, another site)', () => {
    const r = router();
    navigate(r, '/programs/p1');
    navigate(r, `/clients/${ID}/logs/l1`, { replace: true, scroll: false });
    expect(r.push).toHaveBeenCalledWith('/programs/p1', undefined);
    expect(r.replace).toHaveBeenCalledWith(`/clients/${ID}/logs/l1`, { scroll: false });
    expect(moveInPlace('https://example.com/clients/' + ID)).toBe(false);
  });

  it('another tab starts at the top; the same tab stays where it is', () => {
    moveInPlace(`/clients/${ID}/training?view=1w`);
    expect(y).toBe(300);
    moveInPlace(`/clients/${ID}/metrics`);
    expect(y).toBe(0);
  });
});

describe('holdScroll', () => {
  it('does nothing unless the page was just refreshed by the server (no pending router scroll)', () => {
    holdScroll();
    jumpToTop();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('after a refresh, undoes the first jump to the top once, then is spent', () => {
    noteRouterRefresh();
    moveInPlace(`/clients/${ID}/training?view=4w`, { scroll: false });
    jumpToTop();
    expect(y).toBe(300);
    jumpToTop();
    expect(y).toBe(0);
    // Spent: the next same-tab move after no refresh holds nothing.
    y = 200;
    moveInPlace(`/clients/${ID}/training?view=1w`, { scroll: false });
    jumpToTop();
    expect(y).toBe(0);
  });
});
