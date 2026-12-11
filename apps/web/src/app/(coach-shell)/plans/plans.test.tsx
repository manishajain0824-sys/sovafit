// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleCoachingPlan } from '@caltracker/shared';
import { PLAN_ICON_KEYS, PlanIcon } from '@/components/icons/plan-icons';
import { carouselLayout } from './carousel';
import { PlansOverview } from './plans-view';
import { PresentationStage } from './stage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
const doc = () => sampleCoachingPlan('Coach Test', () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`);

let root: Root | null = null;
let host: HTMLElement;
function mount(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
}
beforeEach(() => {
  // jsdom has no layout: the track is 1440 px wide, and there is no ResizeObserver.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1440 });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
});

describe('carouselLayout', () => {
  it('shows three cards whole on a wide screen and an iPad landscape, a centred card on portrait iPad', () => {
    expect(carouselLayout(1440, 3).fit).toBe(true);
    expect(carouselLayout(1024, 3).fit).toBe(true);
    expect(carouselLayout(820, 3).fit).toBe(false);
    expect(carouselLayout(768, 3).fit).toBe(false);
    expect(carouselLayout(1440, 5).fit).toBe(false);
    const l = carouselLayout(820, 3);
    expect(l.pad * 2 + l.card).toBeLessThanOrEqual(820);
    expect(l.pad).toBeGreaterThan(0);
  });
});

describe('PresentationStage', () => {
  it('draws the brand, headline, every package with its features and the price columns', () => {
    mount(createElement(PresentationStage, { doc: doc() }));
    const text = host.textContent ?? '';
    expect(host.querySelector('h1')?.textContent).toContain('Train');
    expect(host.querySelectorAll('article')).toHaveLength(3);
    expect(host.querySelectorAll('article')[2]!.querySelectorAll('li')).toHaveLength(7);
    for (const s of ['Coach Test', 'Essential', 'Complete', 'Elite', '$60', '$45', '$80', '$75', '$55', '1× / week', '2× / week', 'Private Coaching', 'Shared Coaching (2 people)']) {
      expect(text).toContain(s);
    }
    expect(text).toContain('per person per session');
  });

  it('has no editing controls: only the two arrows are buttons, no fields', () => {
    mount(createElement(PresentationStage, { doc: doc() }));
    expect([...host.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Previous package', 'Next package']);
    expect(host.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(0);
  });

  it('shows a contact link only for a safe address', () => {
    const d = doc();
    d.presentation.cta_label = 'Book a call';
    d.presentation.contact_url = 'javascript:alert(1)';
    mount(createElement(PresentationStage, { doc: d }));
    expect(host.querySelector('a')).toBeNull();
    act(() => root!.render(createElement(PresentationStage, { doc: { ...d, presentation: { ...d.presentation, contact_url: 'https://example.com/book' } } })));
    const a = host.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://example.com/book');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('arrows and keys move the raised card, neighbour click too, and stop at the ends', () => {
    mount(createElement(PresentationStage, { doc: doc() }));
    const raised = () => [...host.querySelectorAll('[role="group"]')].findIndex((s) => s.hasAttribute('data-active'));
    const next = host.querySelector<HTMLButtonElement>('[aria-label="Next package"]')!;
    const prev = host.querySelector<HTMLButtonElement>('[aria-label="Previous package"]')!;
    expect(raised()).toBe(1);
    act(() => next.click());
    expect(raised()).toBe(2);
    expect(next.disabled).toBe(true);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })));
    expect(raised()).toBe(1);
    act(() => void host.querySelectorAll<HTMLElement>('[role="group"]')[0]!.click());
    expect(raised()).toBe(0);
    expect(prev.disabled).toBe(true);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Essential, 1 of 3');
  });

  it('an unknown icon key draws the fallback instead of nothing', () => {
    mount(createElement(PlanIcon, { name: 'does-not-exist' }));
    expect(host.querySelector('svg path, svg circle')).not.toBeNull();
    expect(PLAN_ICON_KEYS.length).toBeGreaterThanOrEqual(36);
  });
});

describe('PlansOverview', () => {
  it('empty state offers Start from sample; a saved plan offers Present', () => {
    const start = vi.fn();
    mount(createElement(PlansOverview, { plan: null, onStart: start, saving: false, failed: false }));
    act(() => [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Start from sample'))!.click());
    expect(start).toHaveBeenCalled();
    expect(host.querySelector('a')).toBeNull();
    act(() => root!.render(createElement(PlansOverview, { plan: { revision: 1, doc: doc() }, onStart: start, saving: false, failed: false })));
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/plans/present');
    expect(host.textContent).toContain('Essential · from $45');
  });
});
