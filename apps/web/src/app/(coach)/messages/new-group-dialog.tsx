'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { GROUP_MAX_CLIENTS, GROUP_NAME_MAX, groupNameProblem, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { ClientPicker } from './client-picker';
import { createGroup } from './group-actions';
import styles from './group.module.css';

export function NewGroupDialog({ clients, onClose }: { clients: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const problem = groupNameProblem(name);

  function create() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await createGroup(name, clients.filter((c) => picked.has(c.id)).map((c) => c.id));
        if (!r.ok) {
          setError(r.code);
          return;
        }
        // Close first (it steps the history back), then open the new group.
        await ref.current?.close();
        router.push(`/messages/group/${r.id}`);
        router.refresh();
      } catch (e) {
        setError(failureCode(e, 'group_save_failed'));
      }
    });
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="new-group"
      title="New group"
      titleSafe
      onClose={onClose}
      busy={pending}
      dirty={name !== '' || picked.size > 0}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button onClick={create} pending={pending} disabled={problem !== null} disabledReason="Name the group first" phSafe>
            Create group
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <TextField label="Group name" value={name} maxLength={GROUP_NAME_MAX} onChange={(e) => setName(e.target.value)} />
        <p className={styles.caption}>Members see each other’s first name and photo. You and your team see every group.</p>
        <ClientPicker clients={clients} picked={picked} onChange={setPicked} max={GROUP_MAX_CLIENTS} />
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}
