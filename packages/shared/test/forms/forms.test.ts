import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FORM_QUESTION_HELP_MAX,
  FORM_SECTION_HELP_MAX,
  INITIAL_INTERVIEW,
  OTHER_CHOICE,
  addQuestion,
  answerSections,
  answeredCount,
  formAnswered,
  formCopyName,
  deleteQuestion,
  duplicateQuestion,
  duplicateFormSection,
  emptyForm,
  firstMissing,
  firstMissingInForm,
  followUpParents,
  formFlags,
  filledStatus,
  formMinutes,
  formOutline,
  formsForPerson,
  formatAnswer,
  isAnswered,
  isShown,
  moveQuestion,
  moveFormSection,
  newQuestion,
  parseFormAnswer,
  parseFormDoc,
  questionCount,
  resumeSection,
  sectionShort,
  toggleChoice,
  updateQuestion,
  visibleAnswers,
  withQuestionHelp,
  withSectionHelp,
  helpLinesLost,
  renameFormSection,
  withQuestionType,
  type FormAnswers,
  type FormDoc,
  type FormQuestion,
} from '../../src/forms';

const seq = () => {
  let n = 0;
  return () => (n += 0.0137) % 1;
};
const doc = INITIAL_INTERVIEW;
const q = (id: string): FormQuestion => doc.sections.flatMap((s) => s.questions).find((x) => x.id === id)!;

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations');
const MAIN_GOAL_MIGRATION = '20261224010000_forms_main_goal_pick_several.sql';
const migrations = () => readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
const migration = (f: string) => readFileSync(join(MIGRATIONS, f), 'utf8');
const dollarQuoted = (sql: string, tag: string): unknown => {
  const m = new RegExp(String.raw`\$${tag}\$(.*?)\$${tag}\$`, 's').exec(sql);
  expect(m).not.toBeNull();
  return JSON.parse(m![1]!);
};
/** "Main goal" as the first seed (20261121011000_forms.sql) wrote it: pick one. */
const ORIGINAL_MAIN_GOAL: FormQuestion = {
  id: 'main_goal',
  title: 'Main goal',
  type: 'single',
  required: true,
  options: ['Lose fat', 'Build muscle', 'Get stronger', 'Get fitter', 'Move without pain', 'Sport', 'Feel better'].map((label) => ({
    id: label.toLowerCase().replace(/ /g, '_'),
    label,
  })),
  other: true,
};
/** The interview as it was first seeded, and as forms already sent from it keep it. */
const OLD_DOC: FormDoc = {
  ...doc,
  sections: doc.sections.map((s) => ({ ...s, questions: s.questions.map((x) => (x.id === 'main_goal' ? ORIGINAL_MAIN_GOAL : x)) })),
};

describe('the ready-made interview (QN4)', () => {
  it('has 4 sections and 33 questions, about 10 minutes', () => {
    expect(doc.sections.map((s) => [s.title, s.questions.length])).toEqual([
      ['Goals & Motivation', 6],
      ['Exercise History & Preferences', 6],
      ['Barriers & Expectations', 5],
      ['Health & Lifestyle', 16],
    ]);
    expect(questionCount(doc)).toBe(33);
    expect(formMinutes(doc)).toBe(10);
    expect(formOutline(doc)).toBe('4 sections · 33 questions');
  });

  it('is a valid document', () => {
    expect(parseFormDoc(doc)).toEqual(doc);
  });

  it('flags only medical conditions, medication and pain by default', () => {
    const flagged = doc.sections.flatMap((s) => s.questions).filter((x) => x.flag).map((x) => x.id);
    expect(flagged).toEqual(['medical', 'medication', 'pain']);
  });

  it('is seeded by the newest migration that writes it, exactly as written here', () => {
    const file = migrations().filter((f) => /\$ready\$/.test(migration(f))).at(-1)!;
    expect(file).toBe(MAIN_GOAL_MIGRATION);
    expect(dollarQuoted(migration(file), 'ready')).toEqual(doc);
  });

  it('asks "Main goal" as pick-several, with the same options, still required', () => {
    const goal = q('main_goal');
    expect(goal).toEqual({ ...ORIGINAL_MAIN_GOAL, type: 'multi' });
    expect(goal.options?.map((o) => o.label)).toEqual(['Lose fat', 'Build muscle', 'Get stronger', 'Get fitter', 'Move without pain', 'Sport', 'Feel better']);
  });

  it('changes nothing else from the first seed', () => {
    const first = dollarQuoted(migration(migrations().find((f) => f.endsWith('_forms.sql'))!), 'ready') as FormDoc;
    expect(first).toEqual(OLD_DOC);
  });
});

describe('forms sent before "Main goal" became pick-several', () => {
  const oldGoal = OLD_DOC.sections[0]!.questions[0]!;
  const newGoal = q('main_goal');
  const full: FormAnswers = {
    main_goal: { choices: ['sport'] },
    in_months: { text: 'Run 5 km' },
    importance: { n: 8 },
    confidence: { n: 6 },
    gym_experience: { choices: ['new_to_it'] },
    recent_training: { choices: ['rarely'] },
    days: { choices: ['3'] },
    want_from_coach: { choices: ['a_plan'] },
    coaching_style: { choices: ['balanced'] },
    work_activity: { choices: ['mixed'] },
    medical: { yes: false },
    medication: { yes: false },
    surgeries: { yes: false },
    pain: { yes: false },
  };

  it('show an old one-choice answer under the new question', () => {
    expect(parseFormAnswer({ choices: ['sport'] })).toEqual({ choices: ['sport'] });
    expect(isAnswered(newGoal, { choices: ['sport'] })).toBe(true);
    expect(formatAnswer(newGoal, { choices: ['sport'] })).toBe('Sport');
    expect(formatAnswer(oldGoal, { choices: ['sport'] })).toBe('Sport');
  });

  it('let a client add a second goal to an old answer', () => {
    expect(toggleChoice(newGoal, { choices: ['sport'] }, 'feel_better')).toEqual({ choices: ['sport', 'feel_better'] });
    expect(formatAnswer(newGoal, { choices: ['sport', 'feel_better'] })).toBe('Sport · Feel better');
  });

  it('still open, resume and submit with their own one-choice copy', () => {
    expect(parseFormDoc(OLD_DOC)).toEqual(OLD_DOC);
    // Half filled: resumes where it stopped, and Next still asks for the missing answers.
    expect(firstMissingInForm(OLD_DOC, { main_goal: { choices: ['sport'] } })?.question.id).toBe('in_months');
    expect(toggleChoice(oldGoal, { choices: ['sport'] }, 'feel_better')).toEqual({ choices: ['feel_better'] });
    expect(firstMissingInForm(OLD_DOC, full)).toBeNull();
    expect(firstMissingInForm(doc, full)).toBeNull();
    expect(firstMissingInForm(doc, { ...full, main_goal: { choices: ['sport', 'feel_better'] } })).toBeNull();
    expect(firstMissingInForm(doc, { ...full, main_goal: { choices: [] } })?.question.id).toBe('main_goal');
  });
});

describe('parseFormDoc', () => {
  it('refuses a follow-up of a later question', () => {
    const bad: FormDoc = {
      v: 1,
      sections: [
        {
          id: 's',
          title: 'S',
          questions: [
            { id: 'a', title: 'A', type: 'text', required: false, showIf: { questionId: 'b', equals: 'yes' } },
            { id: 'b', title: 'B', type: 'yesno', required: false },
          ],
        },
      ],
    };
    expect(parseFormDoc(bad)).toBeNull();
  });
  it('refuses duplicate ids and unknown types', () => {
    expect(parseFormDoc({ v: 1, sections: [{ id: 'x', title: 'S', questions: [{ id: 'x', title: 'A', type: 'text', required: false }] }] })).toBeNull();
    expect(parseFormDoc({ v: 1, sections: [{ id: 's', title: 'S', questions: [{ id: 'a', title: 'A', type: 'essay', required: false }] }] })).toBeNull();
    expect(parseFormDoc(null)).toBeNull();
  });
  it('parses answers', () => {
    expect(parseFormAnswer({ choices: ['a'], other: 'x' })).toEqual({ choices: ['a'], other: 'x' });
    expect(parseFormAnswer({ text: 'x'.repeat(501) })).toBeNull();
  });
});

describe('help line under a question', () => {
  const one = (extra: Record<string, unknown>) => ({
    v: 1,
    sections: [{ id: 's', title: 'S', questions: [{ id: 'a', title: 'Why now?', type: 'text', required: false, ...extra }] }],
  });
  const first = (d: FormDoc | null) => d?.sections[0]?.questions[0];

  it('keeps a help line through save and reload, trimmed', () => {
    const saved = parseFormDoc(one({ help: "  Tell us what's driving you to get support right now. " }));
    expect(first(saved)?.help).toBe("Tell us what's driving you to get support right now.");
    // Reload: the stored JSON parses to the same form.
    expect(parseFormDoc(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });
  it('still loads older forms without one', () => {
    const d = parseFormDoc(one({}));
    expect(d).not.toBeNull();
    expect(first(d)?.help).toBeUndefined();
    expect(parseFormDoc(INITIAL_INTERVIEW)).not.toBeNull();
  });
  it('treats an empty or blank help line as none', () => {
    expect(first(parseFormDoc(one({ help: '' })))?.help).toBeUndefined();
    expect(first(parseFormDoc(one({ help: '   ' })))?.help).toBeUndefined();
    expect(JSON.stringify(parseFormDoc(one({ help: ' ' })))).not.toContain('help');
  });
  it('drops a help line over the limit or of the wrong kind, and still loads the form', () => {
    expect(FORM_QUESTION_HELP_MAX).toBe(200);
    expect(first(parseFormDoc(one({ help: 'x'.repeat(200) })))?.help).toHaveLength(200);
    for (const help of ['x'.repeat(201), 7, null, { a: 1 }]) {
      const d = parseFormDoc(one({ help }));
      expect(d).not.toBeNull();
      expect(first(d)?.help).toBeUndefined();
      expect(first(d)?.title).toBe('Why now?');
    }
  });
  it('sets, trims, caps and clears it in the builder', () => {
    const base = q('medication');
    expect(withQuestionHelp(base, '  Any you take daily. ').help).toBe('Any you take daily.');
    expect(withQuestionHelp(base, 'y'.repeat(250)).help).toHaveLength(FORM_QUESTION_HELP_MAX);
    const cleared = withQuestionHelp({ ...base, help: 'old' }, '  ');
    expect('help' in cleared).toBe(false);
  });
  it('cuts at the limit without breaking an emoji', () => {
    // A 2-unit emoji straddling the 200th unit goes whole, never half (a lone surrogate).
    const cut = withQuestionHelp(q('medication'), `${'x'.repeat(199)}😀 more`).help!;
    expect(cut).toBe('x'.repeat(199));
    // A family emoji (one character, several code points) is kept whole or dropped whole.
    const family = '👨‍👩‍👧';
    const cut2 = withQuestionHelp(q('medication'), `${'x'.repeat(196)}${family}`).help!;
    expect(cut2).toBe('x'.repeat(196));
    const fits = withQuestionHelp(q('medication'), `${'x'.repeat(190)}${family}`).help!;
    expect(fits).toBe(`${'x'.repeat(190)}${family}`);
    // Whatever is cut still parses, so the save keeps it.
    for (const help of [cut, cut2, fits]) expect(first(parseFormDoc(one({ help })))?.help).toBe(help);
  });
  it('keeps it when copying a question or a section, and when changing the type', () => {
    const rand = seq();
    let d = emptyForm(rand);
    const s = d.sections[0]!.id;
    const a = withQuestionHelp({ ...newQuestion(d, 'single', rand), title: 'Goal?' }, 'Pick the main one.');
    d = addQuestion(d, s, a);
    const dup = duplicateQuestion(d, a.id, rand);
    expect(dup.doc.sections[0]!.questions.map((x) => x.help)).toEqual(['Pick the main one.', 'Pick the main one.']);
    const sec = duplicateFormSection(d, s, rand);
    expect(sec.doc.sections[1]!.questions[0]!.help).toBe('Pick the main one.');
    expect(withQuestionType(a, 'text').help).toBe('Pick the main one.');
    expect(parseFormDoc(sec.doc)).toEqual(sec.doc);
  });
});

describe('helpLinesLost (a save must refuse, not quietly drop, a help line)', () => {
  const doc = (qHelp: unknown, sHelp?: unknown) => ({
    v: 1,
    sections: [
      {
        id: 's',
        title: 'S',
        ...(sHelp === undefined ? {} : { help: sHelp }),
        questions: [{ id: 'a', title: 'A', type: 'text', required: false, ...(qHelp === undefined ? {} : { help: qHelp }) }],
      },
    ],
  });
  it('is false for no help, blank help and help within the limit (after trimming)', () => {
    expect(helpLinesLost(doc(undefined))).toBe(false);
    expect(helpLinesLost(doc('', '  '))).toBe(false);
    expect(helpLinesLost(doc(`  ${'x'.repeat(FORM_QUESTION_HELP_MAX)}  `, 'x'.repeat(FORM_SECTION_HELP_MAX)))).toBe(false);
  });
  it('is true for help that is too long or not text, on a question or a section', () => {
    expect(helpLinesLost(doc('x'.repeat(FORM_QUESTION_HELP_MAX + 1)))).toBe(true);
    expect(helpLinesLost(doc(undefined, 'x'.repeat(FORM_SECTION_HELP_MAX + 1)))).toBe(true);
    expect(helpLinesLost(doc(7))).toBe(true);
    expect(helpLinesLost(doc(undefined, null))).toBe(true);
  });
  it('leaves other shapes to the schema', () => {
    expect(helpLinesLost(null)).toBe(false);
    expect(helpLinesLost({ v: 1, sections: 'x' })).toBe(false);
    expect(helpLinesLost({ v: 1, sections: [null, { questions: [null, 3] }] })).toBe(false);
  });
});

describe('help line under a section title', () => {
  const sec = (extra: Record<string, unknown>) => ({ v: 1, sections: [{ id: 's', title: 'Goals', questions: [], ...extra }] });
  it('keeps it through save and reload, and loads sections without one', () => {
    const d = parseFormDoc(sec({ help: ' Help us understand what you want to achieve. ' }));
    expect(d?.sections[0]?.help).toBe('Help us understand what you want to achieve.');
    expect(parseFormDoc(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(parseFormDoc(sec({}))?.sections[0]?.help).toBeUndefined();
  });
  it('treats blank as none and drops a bad one without losing the form', () => {
    expect(FORM_SECTION_HELP_MAX).toBe(200);
    expect(parseFormDoc(sec({ help: '  ' }))?.sections[0]?.help).toBeUndefined();
    expect(parseFormDoc(sec({ help: 'x'.repeat(201) }))?.sections[0]?.title).toBe('Goals');
    expect(parseFormDoc(sec({ help: 'x'.repeat(201) }))?.sections[0]?.help).toBeUndefined();
    expect(parseFormDoc(sec({ help: false }))?.sections[0]?.help).toBeUndefined();
  });
  it('sets, clears, and keeps it on rename and section copy', () => {
    let d = withSectionHelp(emptyForm(seq()), emptyForm(seq()).sections[0]!.id, '  Why you are here. ');
    const id = d.sections[0]!.id;
    expect(d.sections[0]!.help).toBe('Why you are here.');
    expect(withSectionHelp(d, id, 'y'.repeat(300)).sections[0]!.help).toHaveLength(FORM_SECTION_HELP_MAX);
    expect(renameFormSection(d, id, 'Goals').sections[0]!.help).toBe('Why you are here.');
    const copy = duplicateFormSection(d, id, seq());
    expect(copy.doc.sections.find((s) => s.id === copy.id)!.help).toBe('Why you are here.');
    d = withSectionHelp(d, id, '');
    expect('help' in d.sections[0]!).toBe(false);
    expect(parseFormDoc(copy.doc)).toEqual(copy.doc);
  });
});

describe('answers', () => {
  it('counts as answered by type', () => {
    expect(isAnswered(q('main_goal'), { choices: [] })).toBe(false);
    expect(isAnswered(q('main_goal'), { choices: ['sport'] })).toBe(true);
    expect(isAnswered(q('medical'), { yes: false })).toBe(true);
    expect(isAnswered(q('importance'), { n: 0 })).toBe(true);
    expect(isAnswered(q('why'), { text: '  ' })).toBe(false);
    expect(isAnswered(q('why'), undefined)).toBe(false);
  });

  it('single replaces and clears, multi toggles, Other keeps its text', () => {
    const single = q('gym_experience');
    expect(toggleChoice(single, { choices: ['new_to_it'] }, '3plus_years')).toEqual({ choices: ['3plus_years'] });
    expect(toggleChoice(single, { choices: ['new_to_it'] }, 'new_to_it')).toEqual({ choices: [] });
    const multi = q('outside_gym');
    expect(toggleChoice(multi, { choices: [OTHER_CHOICE], other: 'Climbing' }, 'yoga')).toEqual({ choices: [OTHER_CHOICE, 'yoga'], other: 'Climbing' });
    expect(toggleChoice(multi, { choices: [OTHER_CHOICE, 'yoga'], other: 'Climbing' }, OTHER_CHOICE)).toEqual({ choices: ['yoga'] });
  });

  it('shows a follow-up only after the matching answer', () => {
    expect(isShown(doc, q('pain_where'), {})).toBe(false);
    expect(isShown(doc, q('pain_where'), { pain: { yes: false } })).toBe(false);
    expect(isShown(doc, q('pain_where'), { pain: { yes: true } })).toBe(true);
    expect(isShown(doc, q('main_goal'), {})).toBe(true);
  });

  it('blocks Next on the first empty shown required question', () => {
    const health = doc.sections[3]!;
    const a: FormAnswers = { work_activity: { choices: ['mixed'] }, medical: { yes: false }, medication: { yes: true }, surgeries: { yes: false } };
    expect(firstMissing(doc, health, a)?.id).toBe('pain');
    a.pain = { yes: true };
    // "Where?" is optional, so a Yes alone is enough.
    expect(firstMissing(doc, health, a)).toBeNull();
    expect(answeredCount(doc, health, a)).toBe(5);
    expect(firstMissingInForm(doc, a)).toEqual({ section: 0, question: q('main_goal') });
  });

  it('counts answered questions in the whole form ("You\'ve answered 3 of 12")', () => {
    const shown = doc.sections.reduce((n, s) => n + s.questions.filter((x) => !x.showIf).length, 0);
    expect(formAnswered(doc, {})).toEqual({ answered: 0, total: shown });
    // A Yes shows "Where?" (one more question); a blank text answer doesn't count.
    const a: FormAnswers = { pain: { yes: true }, why: { text: '  ' }, main_goal: { choices: ['sport'] } };
    expect(formAnswered(doc, a)).toEqual({ answered: 2, total: shown + 1 });
    // An answer to a hidden follow-up doesn't count.
    expect(formAnswered(doc, { pain: { yes: false }, pain_where: { text: 'Knee' } })).toEqual({ answered: 1, total: shown });
  });

  it('formats answers for the coach', () => {
    expect(formatAnswer(q('outside_gym'), { choices: ['walking', 'yoga', OTHER_CHOICE], other: 'climbing twice a month' })).toBe(
      'Walking · Yoga · Other: “climbing twice a month”',
    );
    expect(formatAnswer(q('importance'), { n: 8 })).toBe('8 / 10');
    expect(formatAnswer(q('sleep'), { n: 6.5 })).toBe('6.5 h');
    expect(formatAnswer(q('medical'), { yes: false })).toBe('No');
    expect(formatAnswer(q('why'), { text: ' Hike with my kids ' })).toBe('“Hike with my kids”');
    expect(formatAnswer(q('why'), undefined)).toBeNull();
  });

  it('lists flags with their follow-ups, and highlights them in the answers', () => {
    const a: FormAnswers = {
      main_goal: { choices: ['get_stronger'] },
      medical: { yes: false },
      medication: { yes: true },
      medication_which: { text: 'Ibuprofen some days' },
      pain: { yes: true },
      pain_where: { choices: ['knee', OTHER_CHOICE], other: 'left, on stairs' },
    };
    expect(formFlags(doc, a)).toEqual([
      { questionId: 'medication', label: 'Medication', detail: 'Ibuprofen some days' },
      { questionId: 'pain', label: 'Pain or limits now', detail: 'Knee · Other: “left, on stairs”' },
    ]);
    const health = answerSections(doc, a).find((s) => s.id === 'health')!;
    expect(health.rows).toEqual([
      { questionId: 'medical', label: 'Medical conditions', value: 'No', flagged: false },
      { questionId: 'medication', label: 'Medication', value: 'Yes · “Ibuprofen some days”', flagged: true },
      { questionId: 'pain', label: 'Pain or limits now', value: 'Yes · Knee · Other: “left, on stairs”', flagged: true },
    ]);
    expect(answerSections(doc, a).map((s) => s.id)).toEqual(['goals', 'health']);
  });

  it('drops answers hidden by a changed parent', () => {
    expect(visibleAnswers(doc, { pain: { yes: false }, pain_where: { choices: ['knee'] } })).toEqual({ pain: { yes: false } });
  });

  it('resumes at the first section not done', () => {
    expect(resumeSection(doc, 0)).toBe(0);
    expect(resumeSection(doc, 2)).toBe(2);
    expect(resumeSection(doc, 9)).toBe(3);
    expect(sectionShort(doc.sections[1]!)).toBe('Exercise');
    expect(sectionShort({ id: 'x', title: 'Food & drink', questions: [] })).toBe('Food');
  });
});

describe('builder edits', () => {
  it('adds, duplicates, moves and deletes questions, keeping the form valid', () => {
    const rand = seq();
    let d = emptyForm(rand);
    const s = d.sections[0]!.id;
    const yes = newQuestion(d, 'yesno', rand);
    d = addQuestion(d, s, { ...yes, title: 'Any pain?', flag: true });
    const where = newQuestion(d, 'multi', rand);
    expect(where.options).toHaveLength(2);
    d = addQuestion(d, s, { ...where, title: 'Where?', showIf: { questionId: yes.id, equals: 'yes' } });
    expect(parseFormDoc(d)).not.toBeNull();
    expect(followUpParents(d, where.id).map((x) => x.id)).toEqual([yes.id]);

    // Moving the follow-up above its question drops the condition.
    const moved = moveQuestion(d, where.id, -1);
    expect(moved.sections[0]!.questions[0]!.showIf).toBeUndefined();
    expect(parseFormDoc(moved)).not.toBeNull();

    const dup = duplicateQuestion(d, yes.id, rand);
    expect(dup.doc.sections[0]!.questions.map((x) => x.title)).toEqual(['Any pain?', 'Any pain? (copy)', 'Where?']);
    expect(parseFormDoc(dup.doc)).not.toBeNull();

    // Deleting the parent drops the follow-up's condition.
    const del = deleteQuestion(d, yes.id);
    expect(del.sections[0]!.questions[0]!.showIf).toBeUndefined();
  });

  it('changing a question type keeps what applies and drops follow-ups that no longer fit', () => {
    const pain = q('pain');
    const asText = withQuestionType(pain, 'text');
    expect(asText.flag).toBeUndefined();
    const d = updateQuestion(doc, asText);
    expect(d.sections[3]!.questions.find((x) => x.id === 'pain_where')!.showIf).toBeUndefined();
    expect(parseFormDoc(d)).not.toBeNull();
    // A rename drops the short coach-side name.
    const renamed = updateQuestion(doc, { ...q('medication'), title: 'Any medicines?' });
    expect(renamed.sections[3]!.questions.find((x) => x.id === 'medication')!.short).toBeUndefined();
  });

  it('duplicates a section with fresh ids and follow-ups pointing inside the copy', () => {
    const { doc: d, id } = duplicateFormSection(doc, 'health', seq());
    const copy = d.sections.find((s) => s.id === id)!;
    expect(copy.title).toBe('Health & Lifestyle copy');
    const where = copy.questions.find((x) => x.title === 'Where?')!;
    const pain = copy.questions.find((x) => x.title === 'Any pain or limits right now?')!;
    expect(where.showIf?.questionId).toBe(pain.id);
    expect(parseFormDoc(d)).not.toBeNull();
    expect(moveFormSection(d, id, -1).sections.map((s) => s.title).at(-2)).toBe('Health & Lifestyle copy');
  });

  it('keeps the short name when a section is "renamed" to its own title (only its help line changed)', () => {
    const d: FormDoc = { v: 1, sections: [{ id: 's', title: 'Goals & Motivation', short: 'Goals', questions: [] }] };
    expect(renameFormSection(d, 's', 'Goals & Motivation').sections[0]!.short).toBe('Goals');
    expect(withSectionHelp(renameFormSection(d, 's', 'Goals & Motivation'), 's', 'Why you are here.').sections[0]).toEqual({
      id: 's',
      title: 'Goals & Motivation',
      short: 'Goals',
      help: 'Why you are here.',
      questions: [],
    });
    expect(renameFormSection(d, 's', 'Your goals').sections[0]).not.toHaveProperty('short');
  });

  it('names a copy', () => {
    expect(formCopyName('Initial client interview')).toBe('Initial client interview copy');
  });
});

describe('saved forms for an invite (QN11)', () => {
  const forms = [
    { id: 'a', personName: 'Vera Kim' },
    { id: 'b', personName: '  véra   KIM ' },
    { id: 'c', personName: 'Vera Kimball' },
    { id: 'd', personName: null },
  ];
  it('matches first + last name, ignoring case, accents and spaces', () => {
    expect(formsForPerson(forms, 'Vera', 'Kim').map((f) => f.id)).toEqual(['a', 'b']);
  });
  it('needs both names', () => {
    expect(formsForPerson(forms, 'Vera', '')).toEqual([]);
    expect(formsForPerson(forms, '', 'Kim')).toEqual([]);
  });
  it('says Complete or how far along', () => {
    expect(filledStatus('submitted', 4, 4)).toBe('Complete');
    expect(filledStatus('in_progress', 2, 4)).toBe('2 of 4');
  });
});
