import styles from './answer.module.css';

/**
 * A coach's optional help line (questionnaire drawing): under a question, grey italic (`.help`); under a section title,
 * plain body text (`.shelp`). Renders nothing without text, so there is no empty line or gap.
 */
export function HelpLine({ text, id, kind }: { text: string | undefined; id?: string; kind: 'question' | 'section' }) {
  if (!text) return null;
  return kind === 'question' ? (
    <p id={id} className={styles.help} data-help="">
      {text}
    </p>
  ) : (
    <p id={id} className={styles.sectionHelp} data-section-help="">
      {text}
    </p>
  );
}
