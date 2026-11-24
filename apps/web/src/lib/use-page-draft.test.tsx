// @vitest-environment jsdom
import { act, createElement, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageDraftKey, readPageDraft } from './page-draft';
import { DraftOwner, RestoredNote, usePageDraft } from './use-page-draft';

vi.mock('next/navigation', () => ({ usePathname: () => '/workouts/new' }));
// The page this document "loaded" on (use-page-draft reads it when it loads).
vi.hoisted(() => window.history.replaceState(null, '', '/workouts/new'));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement;
let navType = 'navigate';
let timeOrigin = 0;

beforeEach(() => {
  sessionStorage.clear();
  navType = 'navigate';
  timeOrigin = 0;
  vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => [{ type: navType, name: 'http://localhost/workouts/new' } as unknown as PerformanceEntry]);
  vi.spyOn(performance, 'timeOrigin', 'get').mockImplementation(() => timeOrigin);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.restoreAllMocks();
});

/** A one-field form: its saved copy is "saved". */
function Form({ saved = 'saved' }: { saved?: string }) {
  const [text, setText] = useState(saved);
  const draft = usePageDraft<string>({
    scope: 'name',
    base: saved,
    value: text,
    dirty: text !== saved,
    parse: (raw) => (typeof raw === 'string' ? raw : null),
    onRestore: setText,
  });
  return createElement(
    'div',
    null,
    createElement('input', { value: text, onChange: (e: { target: { value: string } }) => setText(e.target.value), 'aria-label': 'Name' }),
    createElement('button', { type: 'button', onClick: () => setText('typed') }, 'Type'),
    createElement(RestoredNote, { draft, onDiscard: () => setText(saved) }),
  );
}

function mount(userId: string, saved?: string) {
  el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  act(() => root!.render(createElement(DraftOwner, { userId } as { userId: string; children: ReactNode }, createElement(Form, saved === undefined ? {} : { saved }))));
}

/** Simulates the tab reloading: React never unmounts on a reload, so the stored draft stays. */
function reload(userId: string, saved?: string) {
  root = null;
  el.remove();
  navType = 'reload';
  timeOrigin = Date.now() + 1;
  mount(userId, saved);
}

const input = () => el.querySelector('input')!;
const key = (userId: string) => pageDraftKey(userId, '/workouts/new', 'name');

describe('usePageDraft', () => {
  it('keeps unsaved changes and brings them back after a reload, with the note', () => {
    mount('coach-a');
    act(() => el.querySelector('button')!.click());
    expect(readPageDraft(key('coach-a'))).not.toBeNull();
    reload('coach-a');
    expect(input().value).toBe('typed');
    expect(el.querySelector('[data-testid="draft-restored"]')?.textContent).toContain('Restored your unsaved changes.');
  });

  it('Discard on the note goes back to the saved copy and forgets the draft', () => {
    mount('coach-a');
    act(() => el.querySelector('button')!.click());
    reload('coach-a');
    const discard = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Discard')!;
    act(() => discard.click());
    expect(input().value).toBe('saved');
    expect(readPageDraft(key('coach-a'))).toBeNull();
    expect(el.querySelector('[data-testid="draft-restored"]')).toBeNull();
  });

  it("never restores another coach's draft in the same tab", () => {
    mount('coach-a');
    act(() => el.querySelector('button')!.click());
    reload('coach-b');
    expect(input().value).toBe('saved');
    expect(el.querySelector('[data-testid="draft-restored"]')).toBeNull();
  });

  it('drops the draft when the saved copy changed meanwhile', () => {
    mount('coach-a');
    act(() => el.querySelector('button')!.click());
    reload('coach-a', 'saved elsewhere');
    expect(input().value).toBe('saved elsewhere');
    expect(readPageDraft(key('coach-a'))).toBeNull();
  });

  it('does not restore when the page is opened again without a reload', () => {
    mount('coach-a');
    act(() => el.querySelector('button')!.click());
    root = null;
    el.remove();
    timeOrigin = Date.now() + 1;
    mount('coach-a');
    expect(input().value).toBe('saved');
  });

  it('removes the draft when the page is left within the app', () => {
    mount('coach-a');
    act(() => el.querySelector('button')!.click());
    expect(readPageDraft(key('coach-a'))).not.toBeNull();
    act(() => root!.unmount());
    root = null;
    expect(readPageDraft(key('coach-a'))).toBeNull();
  });
});
