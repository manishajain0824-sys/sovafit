'use client';

import { formMinutes, formOutline, type FormDoc, type FormQuestion } from '@caltracker/shared';
import { useId, useRef } from 'react';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import { HelpLine } from './help-line';
import { followUpLabel } from './question-tags';
import styles from './preview.module.css';

/** One question as the client sees it on the phone (board QN7), not answerable. */
function PreviewQuestion({ doc, q }: { doc: FormDoc; q: FormQuestion }) {
  const follow = followUpLabel(doc, q);
  return (
    <div className={styles.question} data-follow-up={follow ? '' : undefined}>
      <p className={styles.questionTitle}>
        {q.title}
        {q.required ? null : <span className={styles.optional}> (optional)</span>}
      </p>
      <HelpLine kind="question" text={q.help} />
      {follow ? <p className={styles.followNote}>{`Shown ${follow.toLowerCase()}`}</p> : null}
      {q.type === 'single' || q.type === 'multi' ? (
        <div className={styles.chips}>
          {(q.options ?? []).map((o) => (
            <span key={o.id} className={styles.chip}>
              {o.label}
            </span>
          ))}
          {q.other ? <span className={styles.chip}>Other</span> : null}
        </div>
      ) : null}
      {q.type === 'yesno' ? (
        <div className={styles.yesNo}>
          <span className={styles.chip}>Yes</span>
          <span className={styles.chip}>No</span>
        </div>
      ) : null}
      {q.type === 'rating' ? (
        <>
          <div className={styles.scale}>
            {Array.from({ length: 11 }, (_, n) => (
              <span key={n} className={styles.scaleBox}>
                {n}
              </span>
            ))}
          </div>
          <div className={styles.ends}>
            <span>{`0 · ${q.minLabel ?? 'Not at all'}`}</span>
            <span>{`10 · ${q.maxLabel ?? 'Very'}`}</span>
          </div>
        </>
      ) : null}
      {q.type === 'slider' ? (
        <>
          <div className={styles.track} aria-hidden="true" />
          <div className={styles.ends}>
            <span>{`${q.min ?? 0}${q.unit ? ` ${q.unit}` : ''}`}</span>
            <span>{`${q.max ?? 10}${q.unit ? ` ${q.unit}` : ''}`}</span>
          </div>
        </>
      ) : null}
      {q.type === 'text' ? <div className={styles.box}>Short answer</div> : null}
      {q.type === 'number' ? <div className={styles.box}>{q.unit ? `Number (${q.unit})` : 'Number'}</div> : null}
    </div>
  );
}

/** Preview (boards QN1–QN2): the whole form, section by section, the way the client will see it. */
export function FormPreview({ name, doc, onClose, onFillIn }: { name: string; doc: FormDoc; onClose: () => void; onFillIn?: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const helpId = useId();
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="form-preview"
      title={name}
      subtitle={`${formOutline(doc)} · about ${formMinutes(doc)} min`}
      size="wide"
      onClose={onClose}
      fullScreenOnPhone
      footer={
        onFillIn ? (
          // Fill in myself (QN9) opens after this closes: a pop-up never opens another.
          <Button variant="secondary" onClick={() => void ref.current?.close().then(onFillIn)} phSafe>
            Fill in myself
          </Button>
        ) : undefined
      }
    >
      <div className={styles.body}>
        {doc.sections.map((s, i) => (
          <section key={s.id} className={styles.section} aria-label={s.title} aria-describedby={s.help ? `${helpId}-${s.id}` : undefined}>
            <p className={styles.step}>{`Section ${i + 1} of ${doc.sections.length}`}</p>
            <h3 className={styles.sectionTitle}>{s.title}</h3>
            <HelpLine kind="section" text={s.help} id={`${helpId}-${s.id}`} />
            {s.questions.length === 0 ? <p className={styles.followNote}>No questions yet</p> : null}
            {s.questions.map((q) => (
              <PreviewQuestion key={q.id} doc={doc} q={q} />
            ))}
          </section>
        ))}
      </div>
    </AdaptiveDialog>
  );
}
