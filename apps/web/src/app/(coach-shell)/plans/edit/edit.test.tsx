// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleCoachingPlan, type PlanDoc, type SavedPlan } from '@caltracker/shared';
import { StalePlanError } from '@/lib/coaching-plans/edit';
import { PresentationStage } from '../stage';
import { Editor } from './edit-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
const plan = (): SavedPlan => ({ revision: 3, doc: sampleCoachingPlan('Coach Test', () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`) });

let root: Root | null = null;
let host: HTMLElement;
function mount(saved: SavedPlan, onSave: (r: number, d: PlanDoc) => Promise<SavedPlan> = (r, d) => Promise.resolve({ revision: r + 1, doc: d }), onReload = () => {}) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Editor, { saved, onSave, onReload })));
}
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const byLabel = (text: string) => [...host.querySelectorAll<HTMLElement>('button, input, textarea')].find((e) => e.getAttribute('aria-label') === text) as HTMLElement;
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
function type(el: HTMLElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const click = (el: HTMLElement) => act(() => el.click());
const nameInput = () => host.querySelector<HTMLInputElement>('input[type="text"]')!;
const flush = () => act(async () => {});

describe('presentation has no editing controls', () => {
  it('renders no inputs or buttons that edit', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const r = createRoot(el);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1440 });
    act(() => r.render(createElement(PresentationStage, { doc: plan().doc })));
    expect(el.querySelector('input, textarea, select')).toBeNull();
    expect(el.textContent).not.toMatch(/Add feature|Remove|Save|Discard|Drag/);
    act(() => r.unmount());
    el.remove();
  });
});

describe('Editor', () => {
  it('edits the name and shows it in the live preview, with Save only once something changed', () => {
    mount(plan());
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
    type(nameInput(), 'Core');
    expect(q('[aria-label="Live preview"]')!.textContent).toContain('Core');
    expect(button('Save').getAttribute('aria-disabled')).toBeNull();
    expect(host.textContent).toContain('Unsaved changes');
  });

  it('reorders packages and features with the move buttons', () => {
    mount(plan());
    const names = () => [...host.querySelectorAll('ul[aria-label^="Packages"] > li button[aria-pressed]')].map((b) => b.textContent);
    expect(names()).toEqual(['Essential', 'Complete', 'Elite']);
    click(byLabel('Move Essential down'));
    expect(names()).toEqual(['Complete', 'Essential', 'Elite']);
    expect(byLabel('Move Complete up').hasAttribute('disabled')).toBe(true);
    const titles = () => [...host.querySelectorAll('ul[aria-label^="Features"] input[type="text"]')].map((i) => (i as HTMLInputElement).value);
    const before = titles();
    click(byLabel(`Move ${before[0]} down`));
    expect(titles()).toEqual([before[1], before[0], before[2]]);
  });

  it('adds and removes a feature', () => {
    mount(plan());
    const count = () => host.querySelectorAll('ul[aria-label^="Features"] > li').length;
    const n0 = count();
    click(button('Add feature'));
    expect(count()).toBe(n0 + 1);
    click(byLabel('Remove New feature'));
    expect(count()).toBe(n0);
  });

  it('keeps typed markup as text', () => {
    mount(plan());
    const sub = host.querySelectorAll<HTMLInputElement>('input[type="text"]')[1]!;
    type(sub, '<img src=x onerror=alert(1)>');
    expect(q('[aria-label="Live preview"] img')).toBeNull();
    expect(q('[aria-label="Live preview"]')!.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('blocks Save with an empty name and with an unreadable price', async () => {
    const onSave = vi.fn((r: number, d: PlanDoc) => Promise.resolve({ revision: r + 1, doc: d }));
    mount(plan(), onSave);
    type(nameInput(), '   ');
    click(button('Save'));
    await flush();
    expect(onSave).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Package name is required.');
    type(nameInput(), 'Essential');
    type(byLabel('1:1 price, 1 per week'), 'abc');
    expect(host.textContent).toContain('Enter prices as numbers');
    click(button('Save'));
    await flush();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves with the loaded revision, then shows Saved', async () => {
    const onSave = vi.fn((r: number, d: PlanDoc) => Promise.resolve({ revision: r + 1, doc: d }));
    mount(plan(), onSave);
    type(byLabel('1:1 price, 1 per week'), '65.5');
    click(button('Save'));
    await flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    const [rev, doc] = onSave.mock.calls[0]!;
    expect(rev).toBe(3);
    expect(doc.prices.find((p) => p.sessions_per_week === 1)).toBeTruthy();
    expect(doc.prices.some((p) => p.price_cents === 6550)).toBe(true);
    expect(host.textContent).toContain('Saved');
  });

  it('says the plan changed on another device when the revision is stale', async () => {
    const onReload = vi.fn();
    mount(plan(), () => Promise.reject(new StalePlanError()), onReload);
    type(nameInput(), 'Core');
    click(button('Save'));
    await flush();
    expect(host.textContent).toContain('changed on another device');
    click(button('Reload latest'));
    expect(onReload).toHaveBeenCalled();
  });

  it('discards back to the saved version after confirming', () => {
    vi.stubGlobal('confirm', () => true);
    mount(plan());
    type(nameInput(), 'Core');
    click(button('Discard'));
    expect(nameInput().value).toBe('Essential');
    expect(host.textContent).toContain('No changes');
  });

  it('asks before leaving while there are unsaved changes', () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    mount(plan());
    const a = document.createElement('a');
    a.href = '/home';
    host.append(a);
    const clean = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => void a.dispatchEvent(clean));
    expect(confirm).not.toHaveBeenCalled();
    type(nameInput(), 'Core');
    const dirty = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => void a.dispatchEvent(dirty));
    expect(confirm).toHaveBeenCalled();
    expect(dirty.defaultPrevented).toBe(true);
  });

  it('limits accents to the palette and changes the preview accent', () => {
    mount(plan());
    const accents = [...host.querySelectorAll('[aria-label="Accent colour"] button')].map((b) => b.textContent);
    expect(accents).toEqual(['Copper', 'Pine', 'Cream']);
    click(button('Pine'));
    expect(q('[aria-label="Live preview"]')!.getAttribute('data-accent')).toBe('pine');
  });
});
