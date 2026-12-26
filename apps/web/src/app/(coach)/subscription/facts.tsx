import styles from './subscription.module.css';

/** Label and value rows, as on the plan card and in the dialog before paying. */
export function Facts({ rows, id }: { rows: readonly { label: string; value: string }[]; id?: string }) {
  return (
    <dl id={id} className={styles.facts}>
      {rows.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
