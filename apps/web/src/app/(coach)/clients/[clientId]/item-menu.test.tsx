// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarItem } from '@/components/calendar/calendar-item';
import { ItemMenu, MENU_SCROLL_GRACE_MS } from './item-menu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The scroll-close only applies to a fixed menu (a grid row too short for it), so placement is forced to 'fixed'.
vi.mock('@/components/calendar/menu-placement', () => ({ placeMenu: () => ({ placement: 'fixed', top: 10, right: 10 }) }));
vi.mock('@/lib/open-layer', () => ({ useBackLayer: () => undefined }));
vi.mock('./actions', () => ({ saveToLibrary: vi.fn(), saveLoggedToLibrary: vi.fn() }));

const item = { id: 'w1', name: 'Push day' } as unknown as CalendarItem;

let root: Root;
let host: HTMLDivElement;
let now: number;
let buttonTop: number;

const menu = () => host.querySelector('[role="menu"]');
const scroll = () => act(() => void document.body.dispatchEvent(new Event('scroll')));

beforeEach(() => {
  now = 1_000_000;
  buttonTop = 300;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ top: buttonTop, left: 50, bottom: buttonTop + 44, right: 94, width: 44, height: 44, x: 50, y: buttonTop, toJSON: () => ({}) }),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(ItemMenu, { item, onDelete: () => undefined })));
  act(() => host.querySelector('button')!.click());
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('ItemMenu closing', () => {
  it('opens', () => {
    expect(menu()).not.toBeNull();
  });

  it('stays open for a scroll right after it opens, even if the button moved', () => {
    buttonTop = 200;
    now += MENU_SCROLL_GRACE_MS - 10;
    scroll();
    expect(menu()).not.toBeNull();
  });

  it('stays open for a later scroll that does not move the button', () => {
    now += MENU_SCROLL_GRACE_MS + 100;
    scroll();
    expect(menu()).not.toBeNull();
  });

  it('closes for a later scroll that moves the button', () => {
    buttonTop = 200;
    now += MENU_SCROLL_GRACE_MS + 100;
    scroll();
    expect(menu()).toBeNull();
  });

  it('closes on Escape', () => {
    act(() => void menu()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(menu()).toBeNull();
  });

  it('closes on a press outside', () => {
    act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(menu()).toBeNull();
  });
});

describe('a workout the client added', () => {
  const options = () => [...host.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
  it('offers Move and Remove, or only Remove', () => {
    const remove = vi.fn();
    act(() => root.render(createElement(ItemMenu, { item, moveLabel: 'Move', onMove: () => undefined, onRemove: remove })));
    expect(options()).toEqual(['Move', 'Remove']);
    act(() => root.render(createElement(ItemMenu, { item, onRemove: remove })));
    expect(options()).toEqual(['Remove']);
    expect(host.querySelector('[role="separator"]')).toBeNull();
    act(() => host.querySelector<HTMLElement>('[role="menuitem"]')!.click());
    expect(remove).toHaveBeenCalled();
  });
});
