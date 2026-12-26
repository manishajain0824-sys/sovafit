// @vitest-environment jsdom
import { act, useLayoutEffect, type ReactNode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryItem } from '@/lib/corrective-library';

vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => null }));
vi.mock('./corrective-dialog', () => ({ CorrectiveDialog: ({ start }: { start: { item: { name: string } | null } }) => <div data-testid="pop-up">{start.item?.name}</div> }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/assessments/corrective/exercises',
  useSearchParams: () => new URLSearchParams(),
}));

import { CorrectiveLibrary } from './library-view';

const item = (key: string, name: string): LibraryItem =>
  ({ key, name, yours: true, custom: true, exerciseId: key, direction: 'under', muscles: [{ muscleId: 'glute_medius', side: 'L' }], dose: { sets: 2, reps: 8, seconds: null, eachSide: true }, imagePath: null, imageUrl: null }) as unknown as LibraryItem;
const page = <CorrectiveLibrary workspaceId="w" items={[item('c:1', 'First'), item('c:2', 'Second')]} builtins={[]} initialShow="all" initialMuscle={null} />;

let box: HTMLDivElement;
let root: Root;
const screenIs = (wide: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 1200px') && wide, media: q, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  box = document.createElement('div');
  box.innerHTML = renderToString(page);
  document.body.append(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

/**
 * Click the second row right after React has taken over the server's page (which knows no screen size) and before it has
 * looked at this screen's width: that is where a fast click in a browser can land.
 */
async function firstClick() {
  let clicked = false;
  const click = () => {
    [...box.querySelectorAll('button')].find((b) => b.textContent?.includes('Second'))!.click();
    clicked = true;
  };
  function Taken({ children }: { children: ReactNode }) {
    useLayoutEffect(() => queueMicrotask(click), []);
    return children;
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  root = hydrateRoot(box, <Taken>{page}</Taken>);
  await vi.waitFor(() => expect(clicked).toBe(true));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await act(async () => {});
}

it('a click while the page is still loading opens the row beside the list on a wide screen, not in the pop-up', async () => {
  screenIs(true);
  await firstClick();
  expect(box.querySelector('[data-testid="pop-up"]')).toBeNull();
  expect(box.querySelector('[data-testid="corrective-pane"]')?.textContent).toContain('Second');
});

it('the same click on a smaller screen opens the pop-up', async () => {
  screenIs(false);
  await firstClick();
  expect(box.querySelector('[data-testid="pop-up"]')?.textContent).toBe('Second');
  expect(box.querySelector('[data-testid="corrective-pane"]')).toBeNull();
});
