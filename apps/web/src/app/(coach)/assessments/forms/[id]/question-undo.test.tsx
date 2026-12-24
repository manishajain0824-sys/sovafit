// @vitest-environment jsdom
import { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_INTERVIEW, updateQuestion, type FormDoc, type FormQuestion } from '@caltracker/shared';
import { useQuestionUndo } from './question-undo';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const all = (d: FormDoc) => d.sections.flatMap((s) => s.questions);
const find = (d: FormDoc, id: string) => all(d).find((q) => q.id === id) as FormQuestion;

let host: HTMLDivElement;
let root: Root;
let api: ReturnType<typeof useQuestionUndo>;
let current: FormDoc;
let saved: FormDoc[];
let edit: (d: FormDoc) => void;

// `apply` stands for the builder's change(): it sets the doc and queues the autosave (here: records what is saved).
function Harness({ inline = false }: { inline?: boolean }) {
  const [doc, setDoc] = useState<FormDoc>(INITIAL_INTERVIEW);
  const latest = useRef(doc);
  const apply = (d: FormDoc) => {
    latest.current = d;
    setDoc(d);
    saved.push(d);
  };
  const hook = useQuestionUndo(doc, () => latest.current, apply, inline);
  useEffect(() => {
    current = doc;
    edit = apply;
    api = hook;
  });
  return <div>{hook.toast}</div>;
}

beforeEach(() => {
  saved = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Harness />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const toast = () => document.querySelector('[role="status"]');
const undo = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!;

describe('deleting a form question', () => {
  it('shows Undo; Undo restores question, options, position and the rules, and saves', () => {
    act(() => api.deleteQuestion('medical'));
    expect(find(current, 'medical')).toBeUndefined();
    expect(find(current, 'medical_which').showIf).toBeUndefined();
    expect(toast()?.textContent).toContain('Deleted');
    expect(saved).toHaveLength(1);
    act(() => undo().click());
    expect(current).toEqual(INITIAL_INTERVIEW);
    expect(saved).toHaveLength(2);
    expect(saved[1]).toEqual(INITIAL_INTERVIEW);
    expect(toast()).toBeNull();
  });

  it('Undo after another edit keeps that edit', () => {
    act(() => api.deleteQuestion('sleep'));
    act(() => edit(updateQuestion(current, { ...find(current, 'occupation'), title: 'Job' })));
    act(() => undo().click());
    expect(find(current, 'occupation').title).toBe('Job');
    expect(find(current, 'sleep')).toEqual(find(INITIAL_INTERVIEW, 'sleep'));
  });

  it('two deletes in a row: one toast; Undo brings back the latest only', () => {
    act(() => api.deleteQuestion('sleep'));
    act(() => api.deleteQuestion('alcohol'));
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(1);
    act(() => undo().click());
    expect(find(current, 'alcohol')).toBeDefined();
    expect(find(current, 'sleep')).toBeUndefined();
  });

  it('leaving the page while it shows leaves nothing behind; a phone draws it in the bar', () => {
    act(() => api.deleteQuestion('sleep'));
    act(() => root.unmount());
    expect(document.querySelector('[role="status"]')).toBeNull();
    root = createRoot(host);
    act(() => root.render(<Harness inline />));
    act(() => api.deleteQuestion('sleep'));
    expect(host.querySelector('[role="status"]')).not.toBeNull();
  });
});
