'use client';

import { useId, useRef } from 'react';
import { setSova } from '@/app/(admin)/coaches/actions';
import { sovaWords } from '@/lib/sova';
import { ConfirmAction } from './confirm-dialog';
import { SovaNote } from './sova-note';
import { Button } from './ui';
import adminStyles from './admin.module.css';
import styles from './sova.module.css';

/** One coach's Sova switch on the Coaches page (owner admins). Every change asks first. */
export function SovaSwitch({ workspaceId, coachId, coachName, on, blocked }: {
  workspaceId: string;
  coachId: string;
  coachName: string | null;
  on: boolean;
  /** Greyed: tapping says why and changes nothing. */
  blocked: boolean;
}) {
  const words = sovaWords(coachName);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const control = (
    <>
      <span className={styles.track}><span className={styles.knob} /></span>
      {on ? 'On' : 'Off'}
    </>
  );
  const buttonProps = {
    role: 'switch',
    'aria-checked': on,
    'aria-label': `Sova for ${coachName?.trim() || 'this coach'}`,
  } as const;
  const className = `${styles.switch} ${on ? styles.on : ''} ${blocked ? styles.blocked : ''}`;

  if (blocked) {
    return (
      <>
        <button type="button" {...buttonProps} aria-disabled="true" className={className} onClick={() => dialog.current?.showModal()}>
          {control}
        </button>
        <dialog ref={dialog} aria-labelledby={titleId} className={`${adminStyles.dialog} ${styles.dialog}`}>
          <div className={adminStyles.dialogForm}>
            <h2 id={titleId} className={`${adminStyles.dialogTitle} ${styles.dialogTitle}`}>Sova can’t be turned on yet</h2>
            <SovaNote>{words.blockedLine}</SovaNote>
            <div className={adminStyles.dialogActions}>
              <Button type="button" className={styles.primary} onClick={() => dialog.current?.close()}>Close</Button>
            </div>
          </div>
        </dialog>
      </>
    );
  }

  return (
    <ConfirmAction
      label={control}
      buttonProps={buttonProps}
      className={className}
      dialogClassName={styles.dialog}
      titleClassName={styles.dialogTitle}
      title={on ? words.offTitle : words.onTitle}
      confirmLabel={on ? 'Turn off' : 'Turn on'}
      action={(form) => setSova(workspaceId, coachId, !on, coachName, form)}
    >
      {on ? <p className={styles.say}>{words.offBody}</p> : words.onBody.map((line) => <p key={line} className={styles.say}>{line}</p>)}
    </ConfirmAction>
  );
}
