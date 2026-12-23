// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeLoad } from '@/lib/home-data';

// The live Home (HomeV2) hands the "Run an Assessment" card the workspace's forms, whether they failed to load, and a retry.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const runHero = vi.fn((props: Record<string, unknown>) => <div data-testid="run-hero" data-forms={JSON.stringify(props.forms)} data-failed={String(props.formsFailed)} />);
vi.mock('@/app/(coach)/assessments/run-hero', () => ({ RunHero: (p: Record<string, unknown>) => runHero(p), RunHeroError: () => <div data-testid="run-hero-error" /> }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({}) }));
vi.mock('@/lib/local-today', () => ({ useBrowserToday: () => '2026-12-23' }));
vi.mock('@/lib/url-state', () => ({ useUrlChoice: (_k: string, _o: unknown, d: unknown) => [d, vi.fn()] }));
vi.mock('@/lib/home-v2/data', () => ({
  loadHomePrefs: () => Promise.resolve({ order: ['assess'], hidden: [], collapsed: [], period: { kind: '7d' } }),
  loadActivityParts: () => Promise.resolve(null),
  loadPausedIds: () => Promise.resolve(new Set<string>()),
  loadExerciseCounts: () => Promise.resolve(new Map()),
  loadOverview: () => Promise.resolve(null),
  saveHomePrefs: () => Promise.resolve(),
}));
vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => null }));
vi.mock('../client-search', () => ({ ClientSearch: () => null }));
vi.mock('../pinned-forms', () => ({ PinnedForms: () => null }));

const { HomeV2 } = await import('./home-v2');

const FORMS = [{ id: 'f1', name: 'Assessment Questionnaire', outline: '4 sections · 28 questions' }];
const HOME = {
  data: { clients: [], workouts: [], assignments: [], prs: [], recentLogs: [] },
  live: [],
  formsToReview: [],
  flagChanges: [],
  assessments: [],
  hero: { clients: [], library: [], templates: [] },
  forms: FORMS,
  pins: [],
  clients: [],
  formsFailed: false,
} as unknown as HomeLoad;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  runHero.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = async (home: HomeLoad, onReload = vi.fn()) => {
  await act(async () => {
    root.render(<HomeV2 coach={{ workspaceId: 'w', userId: 'u' } as never} home={home} loadedAt={1} onReload={onReload} />);
    await Promise.resolve();
  });
  await act(() => Promise.resolve());
  return onReload;
};

describe('HomeV2 passes the forms to the Run an Assessment card', () => {
  it('forms, the failed flag and a retry that reloads Home', async () => {
    const onReload = await render(HOME);
    expect(host.querySelector('[data-testid="run-hero"]')).not.toBeNull();
    const props = runHero.mock.calls.at(-1)![0];
    expect(props.forms).toEqual(FORMS);
    expect(props.formsFailed).toBe(false);
    (props.onRetry as () => void)();
    expect(onReload).toHaveBeenCalledOnce();
  });

  it('a failed forms load reaches the card as formsFailed', async () => {
    await render({ ...HOME, forms: [], formsFailed: true });
    expect(runHero.mock.calls.at(-1)![0].formsFailed).toBe(true);
  });
});
