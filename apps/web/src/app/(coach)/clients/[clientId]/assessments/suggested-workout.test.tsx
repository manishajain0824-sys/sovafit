import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ClientFlag, CorrectiveChoice, CorrectivePick, MuscleId, StoredMark } from '@caltracker/shared';
import type { AssessmentDetail } from './load';
import { PERSON_RUN_PATHS, clientRunPaths } from './links';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./actions', () => ({ finishAssessment: vi.fn(), saveAssessmentPicks: vi.fn(), saveAssessmentReview: vi.fn() }));
vi.mock('@/app/(coach)/clients/[clientId]/flags-actions', () => ({ markFlagsSeen: vi.fn(), setFlagResolved: vi.fn(), saveFlag: vi.fn() }));
vi.mock('../../../programs/[id]/workout-sheet', () => ({ WorkoutSheet: () => null }));

const { ExercisesView } = await import('./exercises-view');
const { AddSheet, SwapSheet } = await import('./suggested-sheets');
const { SuggestedWorkoutCard } = await import('./suggested-card');
const { assessmentOptionGroups } = await import('./suggested-groups');
const { FlagsCard } = await import('@/components/flags/flags-card');

const choice = (exerciseId: string, name: string, direction: 'over' | 'under', muscleId: MuscleId): CorrectiveChoice => ({
  exerciseId,
  name,
  trackingType: 'reps',
  imageUrl: null,
  direction,
  muscles: [{ muscleId, side: 'L' }],
  dose: { sets: 2, reps: 12, seconds: null, eachSide: true },
  correctiveId: null,
  builtinKey: exerciseId,
  evidence: 'moderate',
});
const builtins = [
  choice('roll', 'Calf Foam Roll', 'over', 'calves'),
  choice('side', 'Side Lying Leg Raise', 'under', 'glute_medius'),
  choice('step', 'Step-Down', 'under', 'glute_medius'),
];
/** The same three, with a calf exercise the safety rules know (they do not know Calf Foam Roll), so both groups start with one. */
const known = [choice('raise', 'Calf Raise', 'over', 'calves'), ...builtins.slice(1)];
const mark = (muscleId: MuscleId, status: 'over' | 'under', review: 'confirmed' | 'suggested' = 'confirmed') =>
  ({ muscleId, side: 'L', status, review, sources: [] }) as unknown as StoredMark;
const marks = [mark('glute_medius', 'under'), mark('calves', 'over')];
const knee = { id: 'f1', region: 'knee', side: 'L', type: 'pain', status: 'open', note: '', since: '2026-12-01', clientChange: null, coachSeen: true } as unknown as ClientFlag;
const assessment = (status: 'draft' | 'done' = 'draft') => ({ id: 'a1', slot: 'initial', status, tests: [] }) as unknown as AssessmentDetail;

const john = { id: 'c1', name: 'John White', firstName: 'John' };
type ViewProps = Parameters<typeof ExercisesView>[0];
const view = (over: Partial<ViewProps> = {}) =>
  renderToStaticMarkup(
    <ExercisesView
      client={john}
      paths={PERSON_RUN_PATHS}
      assessment={assessment()}
      marks={marks}
      savedPicks={null}
      coach={[]}
      builtins={builtins}
      labels={{}}
      current
      units={{ weight: 'kg' } as unknown as ViewProps['units']}
      workspaceId="w1"
      prefs={{}}
      flags={[knee]}
      {...over}
    />,
  );
const words = (html: string) => html.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
const caution = 'Open Left knee pain: check this exercise with John';

describe('Suggested workout (after Findings)', () => {
  it('is already made from the default picks: release and stretch first, then strengthen, one Swap per exercise', () => {
    const html = view({ flags: [], builtins: known });
    const text = words(html);
    expect(html).toMatch(/<h1[^>]*>Suggested workout<\/h1>/);
    expect(text).toContain('John White| · Initial|');
    expect(text).not.toContain('per confirmed muscle');
    expect(text).toContain('2 exercises for John’s 2 confirmed muscles');
    const order = ['Release and stretch', 'Calf Raise', 'Strengthen', 'Side Lying Leg Raise'].map((w) => text.indexOf(w));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(order).not.toContain(-1);
    expect(html.match(/data-testid="swap-exercise"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Swap Calf Raise"');
  });

  it('never pre-picks a cautioned exercise; once picked, its row shows the amber caution', () => {
    expect(view()).not.toContain('Step-Down');
    const picks: CorrectivePick[] = [{ muscleId: 'glute_medius', status: 'under', exerciseId: 'step', byCoach: true }];
    const html = view({ savedPicks: picks });
    expect(html).toContain('Step-Down');
    expect(html).toContain(caution);
  });

  it.each([['with an open flag', [knee]], ['with no flag', []]])('%s, an exercise the safety rules cannot check is not pre-picked: its group starts empty, with "+ Add exercise"', (_, flags) => {
    const html = view({ flags });
    expect(html).not.toContain('Calf Foam Roll');
    expect(html).toContain('data-testid="add-exercise-over"');
    expect(words(html)).toContain('1 exercise for John’s 2 confirmed muscles');
  });

  it('hides "+ Add exercise" where nothing is left to add', () => {
    // Calves has one exercise, already in; Step-Down is left for glute medius.
    const html = view({ flags: [], builtins: known });
    expect(html.match(/data-testid="add-exercise-(over|under)"/g)).toEqual(['data-testid="add-exercise-under"']);
  });

  it('a person not in the app: "Finish"; a client: "Choose a day for John"; both with the quiet link', () => {
    const person = words(view());
    expect(person).toContain('|Finish|');
    expect(person).toContain('|Finish without a workout|');
    expect(person).not.toContain('Choose a day');
    const client = words(view({ paths: clientRunPaths('c1', 'John White') }));
    // "for John" and "with John" are apart: on a phone only the spoken label has the name (approved 24 Dec 2026).
    expect(client).toContain('|Choose a day| for John|Share |with John |without a day|');
    expect(client).toContain('|Finish without a workout|');
    expect(client).not.toContain('|Finish|');
  });

  it('once finished there is no "Finish without a workout"', () => {
    expect(view({ assessment: assessment('done') })).not.toContain('Finish without a workout');
  });

  it('no confirmed muscle yet: Back to Findings in the box, no main button', () => {
    const html = view({ marks: [mark('calves', 'over', 'suggested')] });
    const text = words(html);
    expect(text).toContain('|No confirmed muscles yet|');
    expect(text).toContain('|Back to Findings|');
    expect(text).toContain('|Finish without a workout|');
    expect(html).not.toContain('data-testid="suggested-main"');
  });

  it('no confirmed muscle and finished: the reason, and nothing that asks to change locked Findings', () => {
    const text = words(view({ marks: [], assessment: assessment('done') }));
    expect(text).toContain('No muscle was confirmed in Findings, so there is no workout.');
    expect(text).not.toContain('Back to Findings');
    expect(text).not.toContain('Finish without a workout');
  });

  it('every exercise removed: the main button is off and says why', () => {
    const gone: CorrectivePick[] = [{ muscleId: 'calves', status: 'over', exerciseId: 'gone' }];
    const html = view({ savedPicks: gone });
    expect(html.match(/<button[^>]*data-testid="suggested-main"[^>]*>/)?.[0]).toContain('aria-disabled="true"');
    expect(html).toContain('Pick at least one exercise to make the workout.');
  });

  it("a removed client's workout is read-only", () => {
    const html = view({ current: false, paths: clientRunPaths('c1', 'John White') });
    expect(html).toContain('no longer your client');
    expect(html).not.toContain('swap-exercise');
    expect(html).not.toContain('add-exercise-');
  });
});

describe('the sheets', () => {
  const groups = assessmentOptionGroups(assessment(), marks, { coach: [], builtins }, {}, [knee]);
  const picks: CorrectivePick[] = [
    { muscleId: 'glute_medius', status: 'under', exerciseId: 'side' },
    { muscleId: 'calves', status: 'over', exerciseId: 'roll' },
  ];

  it('Swap: the current exercise chosen, the others of the muscle with their caution, and Remove from workout', () => {
    const html = renderToStaticMarkup(<SwapSheet groups={groups} picks={picks} current={picks[0]!} firstName="John" onSwap={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} />);
    const text = words(html);
    expect(text).toContain('Swap · Glute medius');
    expect(html.match(/<button[^>]*data-testid="ex-option"[^>]*>/g)!.map((b) => /aria-checked="(\w+)"/.exec(b)?.[1])).toEqual(['true', 'false']);
    expect(text).toContain('Moderate evidence');
    expect(text).toContain(caution);
    expect(text).toContain('|Remove from workout|');
  });

  it('Add: what is not in the workout yet, under the muscle names, with the caution', () => {
    const html = renderToStaticMarkup(<AddSheet groups={groups} picks={picks} status="under" firstName="John" onAdd={vi.fn()} onClose={vi.fn()} />);
    const text = words(html);
    expect(text).toContain('Add · Strengthen');
    expect(html).toMatch(/<h3[^>]*>Glute medius<\/h3>/);
    expect(text).toContain('Step-Down');
    expect(text).toContain(caution);
    expect(text).not.toContain('Side Lying Leg Raise');
    expect(text).not.toContain('Remove from workout');
  });
});

describe('the report card', () => {
  const groups = assessmentOptionGroups(assessment(), marks, { coach: [], builtins }, {}, [knee]);
  const picks: CorrectivePick[] = [
    { muscleId: 'glute_medius', status: 'under', exerciseId: 'step' },
    { muscleId: 'calves', status: 'over', exerciseId: 'roll' },
  ];
  const card = (over: Partial<Parameters<typeof SuggestedWorkoutCard>[0]> = {}) =>
    renderToStaticMarkup(<SuggestedWorkoutCard groups={groups} picks={picks} firstName="John" person href="/x/exercises" {...over} />);

  it('lists the exercises by group with their dose and caution', () => {
    const text = words(card());
    const order = ['2 exercises for John’s 2 confirmed muscles', 'Release and stretch', 'Calf Foam Roll', 'Strengthen', 'Step-Down', caution].map((w) => text.indexOf(w));
    expect(order).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('a person: kept with the assessment, Change exercises; a client: Open in builder', () => {
    const person = words(card());
    expect(person).toContain('Kept with this assessment. Add John as a client to put it on a day.');
    expect(person).toContain('|Change exercises|');
    const client = words(card({ person: false }));
    expect(client).toContain('|Open in builder|');
    expect(client).not.toContain('Kept with this assessment');
  });

  it('no confirmed muscle: the reason and no button', () => {
    const html = card({ groups: [], picks: [] });
    expect(words(html)).toContain('No muscle was confirmed in Findings, so there is no workout.');
    expect(html).not.toContain('href=');
  });

  it('finished without a workout: offers to pick, and lists nothing', () => {
    const text = words(card({ picks: [] }));
    expect(text).toContain('Pick corrective exercises for the confirmed muscles.');
    expect(text).toContain('|Pick exercises|');
    expect(text).not.toContain('Strengthen');
  });

  it('is never printed (it is for the coach)', () => {
    expect(card()).toContain('data-print-hide');
  });
});

describe('the flags card line', () => {
  const flagsCard = (clientId: string | null) =>
    renderToStaticMarkup(<FlagsCard clientId={clientId} assessmentId="a1" clientName="John White" flags={[]} readOnly={false} today="2026-12-23" />);

  it('says what the client sees, only for a client', () => {
    expect(flagsCard('c1')).toContain('sees these flags in the app, but never your notes.');
    expect(flagsCard(null)).not.toContain('sees these flags in the app');
  });
});
