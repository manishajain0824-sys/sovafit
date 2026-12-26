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

describe('the screens are wired to it', () => {
  it('the logging screen is declared one per workout', () => {
    const layout = read('../app/(app)/_layout.tsx');
    expect(layout).toMatch(/<Stack\.Screen name="log\/\[id\]\/index"[^>]*\bdangerouslySingular\b/);
  });

  it('without a copy on this phone it asks the server instead of stopping', () => {
    const logger = read('../app/(app)/log/[id]/index.tsx');
    expect(logger).toContain('missingLogStep(');
    expect(logger).toContain('shouldLookUpMissingLog(');
  });

  it('the summary asks for the award itself, and Share waits for it', () => {
    const summary = read('../app/(app)/log/[id]/summary.tsx');
    expect(summary).toContain('awardNow(id)');
    expect(summary).toContain('shareTapStep(');
    expect(summary).toMatch(/testID="summary-share"[^>]*busy=\{shareWaiting\}/);
  });
});
