'use client';

import { useState } from 'react';
import { WORDING_B, trimLine, WORDING_BODY_MAX, WORDING_TITLE_MAX, validateLine, type FeedbackKey, type FeedbackText, type FeedbackWording, type GoalDirection } from '@caltracker/shared';
import { Button, Card, ErrorText, TextAreaField, TextField, type FieldError } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { useAfterAction } from '@/lib/page-refresh';
import { saveWording } from './wording-actions';
import styles from './week-plan.module.css';

// N3 PR5 (mockup v63, Wording tab): each of the six hint / praise lines for one client, with Edit, Reset to default and
// a banned-word check as you type. {kcal} = the gap, {days} = e.g. "3 days". Praise is about what they did, never the body.

type Goal = 'lose' | 'gain';
const GROUPS: Record<Goal, { label: string; sections: { title: string; keys: FeedbackKey[] }[] }> = {
  lose: {
    label: 'Lose or maintain',
    sections: [
      { title: 'On target', keys: ['praise_day', 'praise_week'] },
      { title: 'A little over', keys: ['over_lose'] },
      { title: 'A little under', keys: ['under_lose'] },
    ],
  },
  gain: {
    label: 'Gain',
    sections: [
      { title: 'On target', keys: ['praise_day', 'praise_week'] },
      { title: 'Over plan', keys: ['over_gain'] },
      { title: 'Under plan', keys: ['under_gain'] },
    ],
  },
};
const LINE_NAME: Record<FeedbackKey, string> = {
  praise_day: 'Day on target',
  praise_week: 'Week on plan',
  over_lose: 'Over plan',
  under_lose: 'Under plan',
  over_gain: 'Over plan',
  under_gain: 'Under plan',
};
const ISSUE_TEXT = {
  empty_title: 'Add a title.',
  empty_body: 'Add the text.',
  title_long: `Keep the title to ${WORDING_TITLE_MAX} characters.`,
  body_long: `Keep the text to ${WORDING_BODY_MAX} characters.`,
} as const;

const textOf = (w: FeedbackWording, k: FeedbackKey): FeedbackText => w[k] ?? { title: WORDING_B[k].title, body: WORDING_B[k].body };
const isEdited = (w: FeedbackWording, k: FeedbackKey) => w[k] !== undefined;
const sample = (t: string) => t.replace('{kcal}', '217').replace('{days}', '3 days');

export function WordingEditor({ clientId, firstName, wording, direction }: { clientId: string; firstName: string; wording: FeedbackWording; direction: GoalDirection | null }) {
  const after = useAfterAction();
  const [goal, setGoal] = useState<Goal>(direction === 'gain' ? 'gain' : 'lose');
  const [saved, setSaved] = useState<FeedbackWording>(wording);
  const [editing, setEditing] = useState<FeedbackKey | null>(null);
  const [draft, setDraft] = useState<FeedbackText>({ title: '', body: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const name = firstName || 'the client';

  const issue = editing ? validateLine(draft) : null;
  const issueText = issue ? (issue.issue === 'banned' ? `Not saved: "${issue.word}" is not allowed in messages. Suggest a smaller snack or portion instead.` : ISSUE_TEXT[issue.issue]) : null;
  const preview = textOf(saved, editing ?? GROUPS[goal].sections[1]!.keys[0]!);
  const shown = editing ? draft : preview;

  async function commit(next: FeedbackWording) {
    setPending(true);
    setError(null);
    try {
      const r = await saveWording({ clientId, lines: next });
      if (!r.ok) setError({ code: r.code });
      else {
        setSaved(next);
        setEditing(null);
        await after();
      }
    } catch (e) {
      setError({ code: failureCode(e, 'wording_save_failed') });
    } finally {
      setPending(false);
    }
  }

  const start = (k: FeedbackKey) => {
    setEditing(k);
    setDraft(textOf(saved, k));
    setError(null);
  };
  const save = () => {
    if (!editing || issue) return;
    const same = trimLine(draft.title) === WORDING_B[editing].title && trimLine(draft.body) === WORDING_B[editing].body;
    const next = { ...saved };
    if (same) delete next[editing];
    else next[editing] = { title: trimLine(draft.title), body: trimLine(draft.body) };
    void commit(next);
  };
  const reset = (k: FeedbackKey) => {
    const next = { ...saved };
    delete next[k];
    void commit(next);
  };

  return (
    <Card className={styles.card} data-wording-editor>
      <div className={styles.head}>
        <h2 className={styles.heading}>Message wording</h2>
        <span className={styles.note}>{name}</span>
      </div>
      <p className={styles.plain}>Edit what {name} sees. Praise is about what they did, never their body. Use {'{kcal}'} for the gap and {'{days}'} for the number of days. Only changes for {name}.</p>
      <div className={styles.seg} role="tablist" aria-label="Goal">
        {(['lose', 'gain'] as const).map((g) => (
          <button key={g} type="button" role="tab" aria-selected={goal === g} className={goal === g ? styles.segOn : styles.segItem} disabled={pending} onClick={() => { setGoal(g); setEditing(null); setError(null); }}>
            {GROUPS[g].label}
          </button>
        ))}
      </div>
      {GROUPS[goal].sections.map((s) => (
        <div key={s.title}>
          <h3 className={styles.sub}>{s.title}</h3>
          {s.keys.map((k) => {
            const t = textOf(saved, k);
            const on = editing === k;
            return (
              <div key={k} data-wording-row={k}>
                <div className={styles.head}>
                  <b>{LINE_NAME[k]}</b>
                  {isEdited(saved, k) ? <span className={styles.note} data-edited>Edited</span> : null}
                  <span className={styles.spacer} />
                  {!on ? (
                    <Button variant="quiet" size="compact" disabled={pending} onClick={() => start(k)} phSafe>
                      Edit
                    </Button>
                  ) : null}
                </div>
                {on ? (
                  <div>
                    <TextField label="Title" value={draft.title} maxLength={WORDING_TITLE_MAX + 20} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                    <TextAreaField label="Text" rows={3} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} hint={`${draft.body.length} of ${WORDING_BODY_MAX}`} />
                    {issue && issueText ? (
                      <div data-wording-error>
                        <ErrorText code={issue.issue === 'banned' ? 'wording_banned' : 'wording_invalid'}>{issueText}</ErrorText>
                      </div>
                    ) : null}
                    {error ? <ErrorText code={error.code} /> : null}
                    <div className={styles.head}>
                      {isEdited(saved, k) ? (
                        <Button variant="quiet" size="compact" disabled={pending} onClick={() => reset(k)} phSafe>
                          Reset to default
                        </Button>
                      ) : null}
                      <span className={styles.spacer} />
                      <Button variant="secondary" size="compact" disabled={pending} onClick={() => setEditing(null)} phSafe>
                        Cancel
                      </Button>
                      <Button variant="primary" size="compact" pending={pending} disabled={issue !== null} disabledReason={issueText ?? undefined} onClick={save} phSafe>
                        Save wording
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className={styles.plain}>
                    <b>{t.title}</b> {t.body}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <div data-wording-preview>
        <h3 className={styles.sub}>Preview on {name}&apos;s phone</h3>
        <p className={styles.plain}>
          <b>{sample(shown.title)}</b> {sample(shown.body)}
        </p>
      </div>
      {error && editing === null ? <ErrorText code={error.code} /> : null}
    </Card>
  );
}
