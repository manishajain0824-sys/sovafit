import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// There is no renderer in these tests: what joins the parts of "+ Add a workout" on a coming rest day is checked in the
// source. The rules and words are added-workouts-logic.test.ts, the reads and writes added-workouts-api.test.ts.
const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const sheet = read('components/log/swap-sheet.tsx');
const card = read('components/added-workout-card.tsx');
const hook = read('lib/use-added-workouts.ts');
const workouts = read('app/(app)/(tabs)/workouts.tsx');
const today = read('app/(app)/(tabs)/today.tsx');
const plan = read('app/(app)/plan/[id].tsx');
const between = (src: string, from: string, to: string) => {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start, src.indexOf(to, start));
};

describe('the coming rest day', () => {
  it("today's rest day still starts at once; a coming one opens the sheet for that day", () => {
    expect(workouts).toContain('onPress={selected === today ? openUnplanned : () => openAddTo(selected)}');
    expect(between(workouts, 'const openUnplanned = () => {', '};')).toContain('setSheet({ planned: null, swaps: 0 })');
    expect(today).not.toContain('forDay=');
  });
  it('is not called a rest day before it is known whether the client added something', () => {
    expect(workouts).toContain("const isRest = emptyDay === 'rest';");
    expect(today).toContain("const restShown = emptyToday === 'rest';");
  });
  it('an added workout counts for the strip, the drag and the Swap page', () => {
    expect(workouts).toContain('week: dayRows,');
    expect(workouts).toContain('const putBack = added.trade(p.a, p.b);');
    expect(read('lib/use-swap-week.ts')).toContain('added: true as const');
    // It moves with today, but the page swaps planned workouts only.
    expect(sheet).toContain('const onToday = allToday.filter((r) => !r.added);');
  });
});

describe('the sheet for a coming day', () => {
  it('a pick only selects; the button adds, and nothing starts', () => {
    const row = between(sheet, 'const dayRow = (', 'const addError');
    expect(row).toContain('setAddPick(pick);');
    expect(row).not.toMatch(/onPast|onCoachPlan|onAdd/);
    const footer = between(sheet, "{step === 'choose' && forDay && dayCopy ? (", '</BottomSheet>');
    expect(footer).toContain('onPress={() => addPick && forDay.onAdd(addPick)}');
    expect(footer).toContain('disabled={addPick === null}');
    expect(footer).toContain('busy={forDay.busy}');
  });
  it('stays open on a refusal, with its words above the button; closed meanwhile, an alert says them', () => {
    const add = between(workouts, 'async function addToDay(', '\n  }\n');
    expect(add.match(/setSheet\(/g)).toHaveLength(1);
    expect(add).toMatch(/if \(result\.ok\) \{[\s\S]*setSheet\(/);
    expect(add).toContain('if (!sheetOpen.current) Alert.alert(result.message);');
    // The server's day wins: read again after a refusal.
    expect(add).toContain('void load(weekStart);');
    expect(sheet.match(/\{addError\}/g)).toHaveLength(2);
  });
  it('one id per pick: every add goes through addPicker', () => {
    expect(hook).toContain('useState(() => addPicker(addWorkoutToRestDay, randomUUID))');
    expect(hook.match(/addWorkoutToRestDay/g)).toHaveLength(2);
  });
});

describe('the added card', () => {
  it('View only when there is something to view, Start only on its day', () => {
    const hero = between(card, 'export function AddedHeroCard', 'export function AddedDayCard');
    expect(hero).toContain('{view.canView ? <WhitePill label="View"');
    expect(hero.match(/disabled=\{removing\}/g)).toHaveLength(2); // both are dimmed while it is being removed
    expect(hero).toContain('label="Remove"');
    expect(hero).not.toMatch(/onStart|added-start-/);
    expect(workouts).toContain('return a.day > today || !view.canStart ? (');
  });
  // MJ, 24 Dec 2026: a trash can before the word, on every Remove button of an added workout.
  it('every Remove button has the trash can, in the colour of its word and dimmed with it', () => {
    const cards = read('components/today/today-cards.tsx');
    expect(card.match(/label="Remove"/g)).toHaveLength(2);
    expect(card.match(/<WhitePill trash /g)).toHaveLength(2);
    expect(card).toContain('<TrashIcon size={overPhoto ? 16 : 17} color={overPhoto ? onPhoto.text : palette.ink} />');
    expect(card).toContain('gap: overPhoto ? 6 : space[2]');
    expect(between(cards, 'testID={`today-remove-${workout.id}`} label="Remove"', '/>')).toContain('icon={<TrashIcon size={17} color={colors.text2}');
    expect(cards.match(/label="Remove"|^ +Remove$/gm)).toHaveLength(2);
    expect(cards.match(/<TrashIcon /g)).toHaveLength(2);
    expect(between(cards, '<TrashIcon size={16} color={photoCard.text} />', '</Pressable>')).toContain('Remove');
    // The icon says nothing to VoiceOver: the button reads "Remove <name>".
    expect(between(read('components/ui/icons.tsx'), 'export function TrashIcon', '</Svg>')).toContain('{...hidden}');
  });
  it('Remove stays on one line and at least 44 pt high at the largest text', () => {
    expect(between(card, 'function WhitePill', 'type Actions')).toContain('numberOfLines={1}');
    expect(card).toContain("pill: { minHeight: tapTarget.min, maxWidth: '100%', flexDirection: 'row', alignItems: 'center',");
  });
  it("Remove asks with the phone's own alert, Undo does not", () => {
    expect(between(hook, 'const askRemove', 'const trade')).toContain("{ text: 'Cancel', style: 'cancel' }");
    expect(between(hook, 'const undoAdd', 'const askRemove')).not.toContain('Alert');
    for (const src of [workouts, today]) expect(src).toContain('added.askRemove(a, ');
  });
  it('one Undo bar at a time', () => {
    expect(workouts).toContain(') : added.undo && sheet === null ? (');
    expect(between(workouts, 'async function runTrade(', 'return dayTrade.trade(')).toContain('added.dismissUndo();');
    expect(between(workouts, 'async function addToDay(', '\n  }\n')).toContain('dayTrade.dismissUndo();');
  });
  it('is on Today too, for a new client as well', () => {
    expect(today.match(/\{addedCards\}|\? addedCards :/g)).toHaveLength(2);
    expect(today).toContain('swapStart.startAdded(a, source)');
  });
});

describe('the preview of an added workout', () => {
  it('decides its footer by its own day, never as the planned workout it points at', () => {
    expect(plan).toContain('addedAction ? (');
    expect(plan).toContain('const anyTimeId = fromPast || swapFor || addedParam ? null');
    expect(plan).toContain('workout && !swapFor && !anyTimeId && !addedParam');
    expect(plan).toContain('startAdded(addedRow, addedState.sourceOf(addedRow))');
  });
});

describe('a read that failed, and a discard', () => {
  it('both tabs say it could not load instead of "Rest day", with words the app has', () => {
    expect(card).toContain("{WORKOUTS_UNREAD}");
    expect(sheet).toContain('const PAST_FAILED = WORKOUTS_UNREAD;');
    expect(workouts).toContain("emptyDay === 'failed' ? <AddedUnreadCard");
    expect(today.match(/\{unreadCard\}|return unreadCard;/g)).toHaveLength(2);
  });
  it('no day is dragged before the added workouts are known: a trade could not be checked after a lost answer', () => {
    expect(workouts).toContain('allowSwap: allowSwap && added.ready,');
  });
  it('reads again once a discarded session leaves the phone', () => {
    expect(hook).toMatch(/if \(left && on\) void load\(\);/);
  });
  it('a trade is checked against the added workouts too, read from the server and never from the saved copy', () => {
    expect(read('lib/use-day-trade.ts')).toContain('fetchAddedDays(today)');
    expect(read('lib/use-swap-week.ts')).toContain('fetchAddedDays(today)');
    expect(read('lib/added-days.ts')).not.toMatch(/readSaved|catch/);
  });
});

describe('opening a set-aside session again, and whose copy is saved', () => {
  it('Reopen puts the added workout back on the log, and the hook forgets that it was discarded', () => {
    const reopen = between(read('lib/use-active-log.tsx'), 'const reopen = useCallback(', 'const finish = useCallback(');
    expect(reopen).toContain('const again = withAddedLink(server, await readStartedAdded());');
    expect(reopen).toContain('{ log: again, lastSyncedRevision: server.revision }');
    expect(hook).toContain('setDiscarded((d) => withoutReopened(d, { log, pending, finishedLog }));');
  });
  it('the hook takes who is signed in before it reads, and saves only for them', () => {
    const load = between(hook, 'const load = useCallback(', 'useFocusEffect(');
    expect(load.indexOf('await myUserId()')).toBeGreaterThan(-1);
    expect(load.indexOf('await myUserId()')).toBeLessThan(load.indexOf('await fetchAddedWorkouts()'));
    expect(load).toContain('if (me) await saveAddedWorkouts(me, fresh);');
  });

  it('scrolls the name step: large text with the keyboard up is taller than the sheet', () => {
    const name = sheet.slice(sheet.indexOf("{step === 'name' ? ("), sheet.indexOf(') : (\n          <>'));
    expect(name).toMatch(/<ScrollView[\s\S]*testID="swap-name-scroll"[\s\S]*<NameForm[\s\S]*<\/ScrollView>/);
    expect(name).toContain('keyboardShouldPersistTaps="handled"');
    // To the box itself, both as the sheet makes room and once the keyboard is up; both forms say where it is.
    expect(name).toMatch(/onLayout=.*keyboardPad > 0.*showName/);
    expect(sheet).toMatch(/setTimeout\(\(\) => showName\(true\), 250\)/);
    expect(sheet).toMatch(/showName = .*scrollTo\(\{ y: Math\.max\(0, nameY\.current/);
    expect(name.match(/onFieldTop=/g)).toHaveLength(2);
  });
});
