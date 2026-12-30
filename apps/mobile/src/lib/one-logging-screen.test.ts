// Owner, 26 Dec 2026 (live phone): after finishing a workout, Done landed on "This workout isn't open on this phone
// any more." The cause: a second logging screen for the same workout. The "Still training?" reminder (and the Android
// lock-screen card) opened the workout with a plain push, on top of the logging screen already open. Finish replaces
// only the top one with the reveal and the summary; Done then goes back to the older one, whose workout is gone.
// The fix: the logging screen is one per workout in the stack (expo-router's `dangerouslySingular`).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// expo-router's own stack rules and screen-id maker, loaded from its build (no public entry without React Native).
// If an upgrade moves these files this test fails: check then that one workout still gets one logging screen.
const require = createRequire(import.meta.url);
type Route = { key: string; name: string; params?: Record<string, unknown> };
type State = { index: number; routes: Route[] };
type Action = { type: string; payload?: unknown };
type GetId = (o: { params?: Record<string, unknown> }) => string | undefined;
type Options = { routeNames: string[]; routeParamList: Record<string, unknown>; routeGetIdList: Record<string, GetId | undefined> };
const { StackRouter, StackActions } = require('expo-router/build/react-navigation/routers/StackRouter') as {
  StackRouter: (o: { initialRouteName: string }) => { getStateForAction: (s: State, a: Action, o: Options) => State | { state: State } | null };
  StackActions: { push: (name: string, params: object) => Action; replace: (name: string, params: object) => Action };
};
const { getSingularId } = require('expo-router/build/utils/getSingularId') as {
  getSingularId: (name: string, o: { params?: Record<string, unknown> }) => string;
};

const LOGGER = 'log/[id]/index';
const names = ['(tabs)', LOGGER, 'log/[id]/reveal', 'log/[id]/summary', 'coach'];

/** Start a workout, open it once more the way `again` does, finish, Done. */
function finishAfter(singular: boolean, again: (s: (a: Action) => void) => void) {
  const router = StackRouter({ initialRouteName: '(tabs)' });
  const options: Options = {
    routeNames: names,
    routeParamList: {},
    // What <Stack.Screen dangerouslySingular /> hands the stack: expo-router's id for the screen ("log/<id>/index").
    routeGetIdList: singular ? { [LOGGER]: (o) => getSingularId(LOGGER, o) } : {},
  };
  let state = {
    type: 'stack',
    key: 'stack-1',
    index: 0,
    routeNames: names,
    routes: [{ key: 'tabs-1', name: '(tabs)' }],
    preloadedRoutes: [],
    stale: false,
    routeKeySeq: 1,
  } as State;
  const send = (a: Action) => {
    const next = router.getStateForAction(state, a, options);
    if (!next) throw new Error(`the stack refused ${a.type}`);
    state = 'state' in next ? next.state : next;
  };
  send(StackActions.push(LOGGER, { id: 'L1' })); // Start workout
  again(send);
  const loggers = state.routes.filter((r) => r.name === LOGGER).length;
  const top = state.routes[state.index];
  send(StackActions.replace('log/[id]/reveal', { id: 'L1' })); // Finish
  send(StackActions.replace('log/[id]/summary', { id: 'L1' })); // the reveal moves on to the summary
  send({ type: 'GO_BACK' }); // Done
  return { loggers, topParams: top?.params, afterDone: state.routes[state.index]?.name };
}

const reminderTap = (send: (a: Action) => void) => send(StackActions.push(LOGGER, { id: 'L1' }));

describe('one logging screen per workout', () => {
  it('the bug: a plain second open stacks two logging screens, and Done lands on the old one', () => {
    expect(finishAfter(false, reminderTap)).toMatchObject({ loggers: 2, afterDone: LOGGER });
  });

  it('with one screen per workout, the reminder tap reuses it and Done lands where the workout was started', () => {
    expect(finishAfter(true, reminderTap)).toMatchObject({ loggers: 1, afterDone: '(tabs)' });
  });

  it('a lock-screen card link still reaches that one screen with its set (or finish) to open', () => {
    const r = finishAfter(true, (send) => send(StackActions.push(LOGGER, { id: 'L1', set: 'S9' })));
    expect(r).toMatchObject({ loggers: 1, afterDone: '(tabs)', topParams: { id: 'L1', set: 'S9' } });
  });

  it('a reminder tapped with another screen over the logger (a coach message) brings the same logger forward', () => {
    const r = finishAfter(true, (send) => {
      send(StackActions.push('coach', {}));
      reminderTap(send);
    });
    expect(r).toMatchObject({ loggers: 1, afterDone: 'coach' });
  });

  it('two different workouts still get a screen each', () => {
    const r = finishAfter(true, (send) => send(StackActions.push(LOGGER, { id: 'L2' })));
    expect(r.loggers).toBe(2);
  });
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('a take-over that finds another workout open (review, 26 Dec 2026)', () => {
  // A link to workout L2 opens a second logging screen (no copy of L2 here); the take-over finds L1 still open, whose
  // own screen is already underneath. A plain replace would stack two L1 screens; dismissTo (POP_TO) keeps one.
  const stack = (
    action: (name: string, params: object) => Action,
    before: Action[] = [StackActions.push(LOGGER, { id: 'L1' }), StackActions.push(LOGGER, { id: 'L2' })],
  ) => {
    const router = StackRouter({ initialRouteName: '(tabs)' });
    const options: Options = { routeNames: names, routeParamList: {}, routeGetIdList: { [LOGGER]: (o) => getSingularId(LOGGER, o) } };
    let state = {
      type: 'stack',
      key: 'stack-1',
      index: 0,
      routeNames: names,
      routes: [{ key: 'tabs-1', name: '(tabs)' }],
      preloadedRoutes: [],
      stale: false,
      routeKeySeq: 1,
    } as State;
    for (const a of [...before, action(LOGGER, { id: 'L1' })]) {
      const next = router.getStateForAction(state, a, options);
      if (!next) throw new Error(`the stack refused ${a.type}`);
      state = 'state' in next ? next.state : next;
    }
    return state.routes.map((r) => `${r.name}:${typeof r.params?.id === 'string' ? r.params.id : ''}`);
  };

  it('a plain replace would leave two screens of the same workout', () => {
    expect(stack(StackActions.replace)).toEqual(['(tabs):', `${LOGGER}:L1`, `${LOGGER}:L1`]);
  });

  it('dismissTo goes back to the one screen that workout already has', () => {
    expect(stack((name, params) => ({ type: 'POP_TO', payload: { name, params } }))).toEqual(['(tabs):', `${LOGGER}:L1`]);
  });

  // "Add missed sets" on the Summary (Manager, 26 Dec 2026). The workout was finished from elsewhere (the coach, or
  // the 3 hour auto-finish) while its logging screen sat under other screens; its summary is then opened from History.
  const SUMMARY = 'log/[id]/summary';
  const underHistory = [StackActions.push(LOGGER, { id: 'L1' }), StackActions.push('coach', {}), StackActions.push(SUMMARY, { id: 'L1' })];
  const popTo = (name: string, params: object): Action => ({ type: 'POP_TO', payload: { name, params } });

  it('"Add missed sets" with a plain replace would leave two logging screens of that workout', () => {
    expect(stack(StackActions.replace, underHistory)).toEqual(['(tabs):', `${LOGGER}:L1`, 'coach:', `${LOGGER}:L1`]);
  });

  it('"Add missed sets" with dismissTo goes back to the logging screen that is already there', () => {
    expect(stack(popTo, underHistory)).toEqual(['(tabs):', `${LOGGER}:L1`]);
  });

  it('"Add missed sets" with no logging screen underneath opens one in the summary\'s place, as before', () => {
    expect(stack(popTo, [StackActions.push(SUMMARY, { id: 'L1' })])).toEqual(['(tabs):', `${LOGGER}:L1`]);
  });
});

describe('the screens are wired to it', () => {
  it('the logging screen is declared one per workout', () => {
    const layout = read('../app/(app)/_layout.tsx');
    expect(layout).toMatch(/<Stack\.Screen name="log\/\[id\]\/index"[^>]*\bdangerouslySingular\b/);
  });

  it('without a copy on this phone it asks the server instead of stopping', () => {
    const logger = read('../app/(app)/log/[id]/index.tsx');
    expect(logger).toContain('missingLogStep(');
    expect(logger).toContain('actOnMissingLog(');
    // Only the screen's own Finish or Discard keeps it from looking (not "it had the workout open").
    // `leaving` is state, not a ref: a Finish that fails after the workout went away redraws and looks it up.
    expect(logger).toContain('shouldLookUpMissingLog({ leavingHere: leaving })');
    expect(logger).toContain('const [leaving, setLeaving] = useState(false);');
    expect(logger).toContain("notOpened: () => setLookup({ kind: 'held' })");
    expect(logger.match(/setLeaving\(true\)/g)?.length).toBe(2);
    // The server is asked with a time limit, and another workout's screen is reached with dismissTo.
    expect(logger).toMatch(/within\(\s*fetchLog\(id\)/);
    expect(logger).toContain("router.dismissTo({ pathname: '/log/[id]'");
  });

  it('"Add missed sets" reaches the logging screen with dismissTo, never a plain replace', () => {
    const summary = read('../app/(app)/log/[id]/summary.tsx');
    expect(summary).toContain("router.dismissTo({ pathname: '/log/[id]', params: { id: open.id } })");
    expect(summary).not.toContain("router.replace({ pathname: '/log/[id]'");
  });

  it('the summary asks for the award itself, and Share waits for it', () => {
    const summary = read('../app/(app)/log/[id]/summary.tsx');
    expect(summary).toContain('awardNow(id)');
    expect(summary).toContain('shareTapStep(');
    expect(summary).toMatch(/testID="summary-share"[^>]*busy=\{shareWaiting \|\| picture\.saving\}/);
    // A waiting Share is given up when another screen opens over the summary, and on "Add missed sets".
    expect(summary).toContain("setShareWaiting(shareStillWaiting('blur'))");
    expect(summary).toContain("setShareWaiting(shareStillWaiting('reopen'))");
    expect(summary).toContain('waitingShareStep(');
  });
});
