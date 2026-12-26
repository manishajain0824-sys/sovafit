import { describe, expect, it } from 'vitest';
import { FORM_MAX_QUESTIONS, INITIAL_INTERVIEW, deleteQuestion, duplicateQuestion, parseFormDoc, restoreQuestion, updateQuestion, withQuestionHelp, withSectionHelp } from '../../src/forms';
import type { FormDoc, FormQuestion } from '../../src/forms';

const doc: FormDoc = INITIAL_INTERVIEW;
const all = (d: FormDoc) => d.sections.flatMap((s) => s.questions);
const find = (d: FormDoc, id: string) => all(d).find((q) => q.id === id) as FormQuestion;

describe('restoreQuestion (Undo for deleting a question)', () => {
  it('puts a plain question back at its place, unchanged', () => {
    const gone = deleteQuestion(doc, 'sleep');
    expect(find(gone, 'sleep')).toBeUndefined();
    expect(restoreQuestion(gone, doc, 'sleep')).toEqual(doc);
  });

  it('puts back the options of a choice question and its own follow-up rule', () => {
    const gone = deleteQuestion(doc, 'medical_which');
    const back = restoreQuestion(gone, doc, 'medical_which');
    expect(find(back, 'medical_which')).toEqual(find(doc, 'medical_which'));
    expect(find(back, 'medical_which').showIf).toEqual({ questionId: 'medical', equals: 'yes' });
  });

  it('restores follow-up rules that pointed at it (the delete dropped them)', () => {
    const gone = deleteQuestion(doc, 'medical');
    expect(find(gone, 'medical_which').showIf).toBeUndefined();
    const back = restoreQuestion(gone, doc, 'medical');
    expect(back).toEqual(doc);
    expect(parseFormDoc(back)).not.toBeNull();
  });

  it('keeps edits made since, and does not overwrite a rule the coach changed', () => {
    const gone = deleteQuestion(doc, 'medical');
    let d = updateQuestion(gone, { ...find(gone, 'occupation'), title: 'Job' });
    d = updateQuestion(d, { ...find(d, 'medical_which'), showIf: { questionId: 'medication', equals: 'no' } });
    const back = restoreQuestion(d, doc, 'medical');
    expect(find(back, 'occupation').title).toBe('Job');
    expect(find(back, 'medical_which').showIf).toEqual({ questionId: 'medication', equals: 'no' });
    expect(find(back, 'medical')).toEqual(find(doc, 'medical'));
  });

  it('goes after the nearest earlier question still there, and is a no-op when already back', () => {
    const gone = deleteQuestion(deleteQuestion(doc, 'medical'), 'work_activity');
    const back = restoreQuestion(gone, doc, 'medical');
    const ids = back.sections[3]!.questions.map((q) => q.id);
    expect(ids[ids.indexOf('medical') - 1]).toBe('nicotine');
    expect(ids.indexOf('medical')).toBe(doc.sections[3]!.questions.findIndex((q) => q.id === 'medical') - 1);
    expect(restoreQuestion(doc, doc, 'medical')).toBe(doc);
  });

  it('brings the question back with its help line, and keeps a section help line written since the delete', () => {
    const before = updateQuestion(doc, withQuestionHelp(find(doc, 'sleep'), 'On a normal night.'));
    const since = withSectionHelp(deleteQuestion(before, 'sleep'), 'health', 'Only what you want to share.');
    const back = restoreQuestion(since, before, 'sleep');
    expect(find(back, 'sleep').help).toBe('On a normal night.');
    expect(back).toEqual(withSectionHelp(before, 'health', 'Only what you want to share.'));
    expect(parseFormDoc(back)).not.toBeNull();
  });

  it('a question whose section is gone is left alone', () => {
    const noSection = { ...doc, sections: doc.sections.filter((s) => s.id !== 'health') };
    expect(restoreQuestion(noSection, doc, 'sleep')).toBe(noSection);
  });
});

describe('restoreQuestion keeps the form saveable', () => {
  it('drops the rule when its parent was deleted meanwhile', () => {
    const gone = deleteQuestion(doc, 'medical_which');
    const noParent = deleteQuestion(gone, 'medical');
    const back = restoreQuestion(noParent, doc, 'medical_which');
    expect(find(back, 'medical_which')).toBeDefined();
    expect(find(back, 'medical_which').showIf).toBeUndefined();
    expect(parseFormDoc(back)).not.toBeNull();
  });

  it('refuses at the question limit: the same document, still valid', () => {
    const gone = deleteQuestion(doc, 'sleep');
    let d = gone;
    let n = 0;
    while (all(d).length < FORM_MAX_QUESTIONS && n++ < 200) d = duplicateQuestion(d, 'occupation').doc;
    expect(all(d)).toHaveLength(FORM_MAX_QUESTIONS);
    const out = restoreQuestion(d, doc, 'sleep');
    expect(out).toBe(d);
    expect(parseFormDoc(out)).not.toBeNull();
  });
});
