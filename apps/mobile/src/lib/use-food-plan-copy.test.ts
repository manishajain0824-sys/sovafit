import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import type { PlanState } from './week-plan-logic';

// The food provider run without a renderer: plain slots for the hooks, one pass, and the effects by hand. What counts
// here is what ends up in the phone's storage, and in which order.
const slots: unknown[] = [];
let at = 0;
const effects: (() => unknown)[] = [];
vi.mock('react', async (load) => {
  const slot = <T,>(make: () => T): T => {
    const i = at++;
    if (!(i in slots)) slots[i] = make();
    return slots[i] as T;
  };
  return {
    ...(await load<typeof import('react')>()),
    useState: (init: unknown) => {
      const box = slot(() => ({ v: typeof init === 'function' ? (init as () => unknown)() : init }));
      return [box.v, (next: unknown) => void (box.v = typeof next === 'function' ? (next as (v: unknown) => unknown)(box.v) : next)];
    },
    useRef: (v: unknown) => slot(() => ({ current: v })),
    useMemo: (f: () => unknown) => f(),
    useCallback: (f: unknown) => f,
    useEffect: (f: () => unknown) => void effects.push(f),
  };
});
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('./session', () => ({ useSession: () => ({ session: { user: { id: 'u' } }, workspace: { workspaceId: 'w' } }) }));
vi.mock('./use-coach-profile', () => ({ useCoachProfile: () => null }));
vi.mock('./outbox-files', () => ({ deletePhotoFiles: () => undefined, persistPhoto: () => undefined }));
vi.mock('./food-queue', () => ({ createFoodQueue: () => ({ load: () => Promise.resolve(), flush: () => Promise.resolve(), stop: () => undefined }) }));
vi.mock('./send-as', () => ({ sendAsOutbox: (_me: string, send: unknown) => send }));
vi.mock('./food-api', () => {
  const offline = () => Promise.reject(new Error('offline'));
  return { fetchCoachMealsCached: offline, fetchGoalSource: offline, fetchMealHistory: offline, fetchMealsOn: offline, fetchTargets: offline, keepDayCopy: () => Promise.resolve(), readFoodCache: () => new Promise(() => undefined), sendFoodOp: offline };
});

const KEY_PART = 'weekplan.w';
const store = new Map<string, string>();
/** Storage reads of the plan wait for this, as on a slow launch. */
let gate: Promise<void> = Promise.resolve();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => {
      if (k.includes(KEY_PART)) await gate;
      return store.get(k) ?? null;
    },
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    removeItem: () => Promise.resolve(),
  },
}));

type Answer = { data: unknown; error: { message: string } | null };
const answers: Record<string, Answer> = {};
vi.mock('./supabase', () => ({
  supabase: {
    from(table: string) {
      const q: Record<string, unknown> = { then: (ok: (a: Answer) => unknown) => Promise.resolve(answers[table] ?? { data: null, error: { message: 'offline' } }).then(ok) };
      for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'limit', 'maybeSingle']) q[m] = () => q;
      return q;
    },
  },
}));

const { FoodProvider } = await import('./use-food');
const { readPlanCache, writePlanCache } = await import('./week-plan-api');
const { EMPTY_PLAN_STATE } = await import('./week-plan-logic');

const stretch = { startsOn: '2026-12-21', endsOn: '2026-12-27', label: 'Holiday', targets: { calories: 2300, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' as const } };
const saved: PlanState = { ...EMPTY_PLAN_STATE, minCalories: 1400, temps: [stretch], records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'linear' } }] };
const rowOf = { starts_on: '2026-12-28', ends_on: '2026-12-29', label: 'New', calories: 2000, protein_g: null, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null, high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null };
const settle = () => new Promise((r) => setTimeout(r, 5));

/** Mounts the provider; a screen inside asks for its day before the provider's own effects run, as React does it. */
function open() {
  slots.length = effects.length = at = 0;
  const outer = FoodProvider({ children: null }) as ReactElement<object>;
  const inner = (outer.type as (p: object) => ReactElement<{ value: { loadDay: (d: string) => Promise<void> } }>)(outer.props);
  const loading = inner.props.value.loadDay('2026-12-24');
  for (const run of effects) run();
  return loading;
}

/** The reads end while the saved copy is still being read. */
async function openSlowly() {
  let release = () => undefined as void;
  gate = new Promise((r) => (release = r));
  const loading = open();
  await settle();
  const before = store.get([...store.keys()].find((k) => k.includes(KEY_PART))!);
  release();
  await loading;
  await settle();
  return before;
}

beforeEach(async () => {
  for (const k of Object.keys(answers)) delete answers[k];
  store.clear();
  gate = Promise.resolve();
  await writePlanCache('u', 'w', saved);
});

describe('the saved plan when reads fail before it has loaded', () => {
  it('both reads failed: the copy is left exactly as it was', async () => {
    const was = store.get([...store.keys()][0]);
    expect(await openSlowly()).toBe(was);
    expect(await readPlanCache('u', 'w')).toEqual(saved);
  });
  it('only the stretches failed: the plan is saved, the saved stretches stay', async () => {
    answers.nutrition_week_plans = { data: [], error: null };
    answers.nutrition_targets = { data: { min_calories: 1500 }, error: null };
    await openSlowly();
    expect(await readPlanCache('u', 'w')).toMatchObject({ records: [], minCalories: 1500, temps: [stretch] });
  });
  it('only the plan failed: the stretches are saved, the saved plan stays', async () => {
    answers.nutrition_temp_goals = { data: [rowOf], error: null };
    await openSlowly();
    const now = await readPlanCache('u', 'w');
    expect(now).toMatchObject({ records: saved.records, minCalories: 1400 });
    expect(now.temps.map((t) => t.label)).toEqual(['New']);
  });
  it('and nothing is written when both fail after it has loaded', async () => {
    await open();
    await settle();
    expect(await readPlanCache('u', 'w')).toEqual(saved);
  });
});
