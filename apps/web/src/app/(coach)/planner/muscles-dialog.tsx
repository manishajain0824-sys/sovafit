'use client';

import { useId, useState } from 'react';
import { LIBRARY_MUSCLE_NAMES, cleanMuscleEdit, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from './muscles-dialog.module.css';

type Edit = { primary: readonly string[]; secondary: readonly string[] };

const label = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * The Planner's "Muscles…" editor for one exercise: tap muscles for Primary and Secondary. An edit is for the whole
 * workspace (every workout that uses the exercise), which the dialog says. A muscle is either primary or secondary:
 * tapping it in one list takes it out of the other.
 */
export function MusclesDialog({
  exerciseName,
  initial,
  onSave,
  onClose,
}: {
  exerciseName: string;
  initial: Edit;
  /** Saves for the workspace; resolves to an error code, or null when saved (the parent then closes this). */
  onSave: (edit: Edit) => Promise<ErrorCode | null>;
  onClose: () => void;
}) {
  const start = cleanMuscleEdit(initial);
  const [primary, setPrimary] = useState<string[]>(start.primary);
  const [secondary, setSecondary] = useState<string[]>(start.secondary);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const errorId = useId();
  const dirty = primary.join() !== start.primary.join() || secondary.join() !== start.secondary.join();

  const toggle = (kind: 'primary' | 'secondary', name: string) => {
    if (saving) return;
    const [mine, setMine, other, setOther] = kind === 'primary' ? ([primary, setPrimary, secondary, setSecondary] as const) : ([secondary, setSecondary, primary, setPrimary] as const);
    setMine(mine.includes(name) ? mine.filter((m) => m !== name) : [...mine, name]);
    if (!mine.includes(name)) setOther(other.filter((m) => m !== name));
  };

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    const code = await onSave({ primary, secondary });
    if (code !== null) {
      setError(code);
      setSaving(false);
    }
  }

  return (
    <AdaptiveDialog
      historyId="planner-muscles"
      title={`Muscles: ${exerciseName}`}
      subtitle="Applies to every workout that uses this exercise."
      dirty={dirty}
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} aria-disabled={saving || undefined}>
            Cancel
          </Button>
          <Button onClick={() => void save()} aria-disabled={saving || undefined}>
            {saving ? 'Saving…' : 'Save muscles'}
          </Button>
        </>
      }
    >
      {(['primary', 'secondary'] as const).map((kind) => {
        const chosen = kind === 'primary' ? primary : secondary;
        return (
          <div key={kind} role="group" aria-label={kind === 'primary' ? 'Primary muscles' : 'Secondary muscles'} className={styles.group}>
            <div className={styles.groupTitle}>{kind === 'primary' ? 'Primary' : 'Secondary'}</div>
            <div className={styles.chips}>
              {LIBRARY_MUSCLE_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={cx(styles.chip, chosen.includes(name) && styles.chipOn)}
                  aria-pressed={chosen.includes(name)}
                  aria-describedby={error ? errorId : undefined}
                  onClick={() => toggle(kind, name)}
                >
                  {label(name)}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {error ? (
        <ErrorText id={errorId} code={error} />
      ) : null}
    </AdaptiveDialog>
  );
}
