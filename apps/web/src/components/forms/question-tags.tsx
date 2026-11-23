import { FORM_TYPE_LABELS, findQuestion, type FormDoc, type FormQuestion } from '@caltracker/shared';
import { FlagIcon, SubIcon, TypeIcon } from './form-icons';
import styles from './forms.module.css';

/** "If Yes" / "If Lose fat": what the follow-up waits for. */
export function followUpLabel(doc: FormDoc, q: FormQuestion): string | null {
  if (!q.showIf) return null;
  const parent = findQuestion(doc, q.showIf.questionId);
  if (!parent) return null;
  if (parent.type === 'yesno') return q.showIf.equals === 'yes' ? 'If Yes' : 'If No';
  const option = parent.options?.find((o) => o.id === q.showIf!.equals);
  return option ? `If ${option.label}` : null;
}

/** A question's tags (board QN2/QN4): its type, Required, the follow-up condition, Flags Yes, a slider's range. */
export function QuestionTags({ doc, q }: { doc: FormDoc; q: FormQuestion }) {
  const follow = followUpLabel(doc, q);
  const range = q.type === 'slider' && q.min !== undefined && q.max !== undefined ? `${q.min}–${q.max}${q.unit ? ` ${q.unit}` : ''}` : null;
  return (
    <span className={styles.tags}>
      <span className={styles.typeTag} data-ph-safe="">
        <TypeIcon type={q.type} />
        {FORM_TYPE_LABELS[q.type]}
      </span>
      {q.required ? (
        <span className={styles.requiredTag} data-ph-safe="">
          Required
        </span>
      ) : null}
      {follow ? (
        <span className={styles.ifTag}>
          <SubIcon />
          {follow}
        </span>
      ) : null}
      {q.type === 'yesno' && q.flag ? (
        <span className={styles.flagTag} data-ph-safe="">
          <FlagIcon />
          Flags Yes
        </span>
      ) : null}
      {range ? <span className={styles.mini}>{range}</span> : null}
    </span>
  );
}

/** The answer chips, in full ("Lose fat", "Build muscle" … "Other…") or compact ("Lose fat · Build muscle · Get stronger +5"). */
export function AnswerChips({ q, compact = false }: { q: FormQuestion; compact?: boolean }) {
  const options = q.options ?? [];
  if (options.length === 0) return null;
  if (compact) {
    const more = options.length - 3 + (q.other ? 1 : 0);
    return (
      <span className={styles.mini}>
        {options
          .slice(0, 3)
          .map((o) => o.label)
          .join(' · ')}
        {more > 0 ? ` +${more}` : ''}
      </span>
    );
  }
  return (
    <span className={styles.answerChips}>
      {options.map((o) => (
        <span key={o.id} className={styles.answerChip}>
          {o.label}
        </span>
      ))}
      {q.other ? <span className={`${styles.answerChip} ${styles.answerChipOther}`}>Other…</span> : null}
    </span>
  );
}
