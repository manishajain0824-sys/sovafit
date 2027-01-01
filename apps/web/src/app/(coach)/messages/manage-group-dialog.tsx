'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { GROUP_MAX_CLIENTS, GROUP_NAME_MAX, GROUP_PHOTO_MAX_BYTES, groupIconPaths, groupNameProblem, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { compressPhoto, PhotoError } from '@/lib/image-resize';
import type { Outcome } from './actions';
import { ClientPicker } from './client-picker';
import { addMembers, archiveGroup, removeMember, renameGroup, setGroupAdmin, setGroupIcon } from './group-actions';
import type { GroupDetail } from './group-data';
import { GroupIcon } from './group-icon';
import { useBrowserSupabase } from './use-realtime';
import styles from './group.module.css';

/** Name, members and archive of one group. Removing and archiving ask again in place (no pop-up over a pop-up). */
export function ManageGroupDialog({ group, onClose }: { group: GroupDetail; onClose: () => void }) {
  const router = useRouter();
  const supabase = useBrowserSupabase();
  const fileRef = useRef<HTMLInputElement>(null);
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [name, setName] = useState(group.name);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const room = GROUP_MAX_CLIENTS - group.members.length;
  const toAdd = group.others.filter((c) => picked.has(c.id)).map((c) => c.id);

  function run(action: () => Promise<Outcome>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        const r = await action();
        if (!r.ok) {
          setError(r.code);
          return;
        }
        setAsking(null);
        after?.();
        router.refresh();
      } catch (e) {
        setError(failureCode(e, 'group_save_failed'));
      }
    });
  }

  /** Compresses the picture here (1600 px, plus a thumbnail), uploads both files, then points the group at the new one. */
  function chooseIcon(file: File | undefined) {
    if (!file) return;
    setError(null);
    run(async () => {
      try {
        const { full, thumb, ext } = await compressPhoto(file, GROUP_PHOTO_MAX_BYTES);
        const paths = groupIconPaths(group.workspaceId, group.id, crypto.randomUUID(), ext);
        const type = full.type;
        const up = await supabase.storage.from('group-chat-icons').upload(paths.full, full, { contentType: type, upsert: false });
        if (up.error) return { ok: false, code: 'upload_failed' };
        const upThumb = await supabase.storage.from('group-chat-icons').upload(paths.thumb, thumb, { contentType: type, upsert: false });
        if (upThumb.error) return { ok: false, code: 'upload_failed' };
        return await setGroupIcon(group.id, paths.full);
      } catch (e) {
        return { ok: false, code: e instanceof PhotoError ? 'avatar_unusable' : 'upload_failed' };
      } finally {
        if (fileRef.current) fileRef.current.value = '';
      }
    });
  }

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="manage-group"
      title={group.archived ? 'Members' : 'Manage group'}
      titleSafe
      onClose={onClose}
      busy={pending}
      dirty={!group.archived && name.trim() !== group.name}
      discardText="The new name isn't saved yet."
      footer={
        <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
          Close
        </Button>
      }
    >
      <div className={styles.form}>
        {error ? <ErrorText code={error} /> : null}
        {group.archived ? null : (
          <div className={styles.iconRow}>
            <GroupIcon name={group.name} iconPath={group.iconPath} />
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" className={styles.fileInput} tabIndex={-1} aria-label="Choose an icon picture" disabled={pending} onChange={(e) => chooseIcon(e.target.files?.[0])} />
            <Button variant="secondary" size="compact" disabled={pending} onClick={() => fileRef.current?.click()} phSafe>
              {group.iconPath ? 'Change icon' : 'Add icon'}
            </Button>
            {group.iconPath ? (
              <Button variant="quiet" size="compact" disabled={pending} onClick={() => run(() => setGroupIcon(group.id, null))} phSafe>
                Remove icon
              </Button>
            ) : null}
          </div>
        )}
        {group.archived ? null : (
          <div className={styles.inline}>
            <TextField label="Group name" value={name} maxLength={GROUP_NAME_MAX} onChange={(e) => setName(e.target.value)} />
            <Button variant="secondary" size="compact" disabled={groupNameProblem(name) !== null || name.trim() === group.name || pending} disabledReason="Change the name first" onClick={() => run(() => renameGroup(group.id, name))} phSafe>
              Rename
            </Button>
          </div>
        )}
        <h3 className={styles.sectionTitle}>{`Members (${group.members.length} of ${GROUP_MAX_CLIENTS})`}</h3>
        {group.members.length === 0 ? <p className={styles.caption}>No clients in this group yet.</p> : null}
        <ul className={styles.choices} aria-label="Members">
          {group.members.map((m) => (
            <li key={m.id} className={styles.member}>
              {asking === `admin:${m.id}` ? (
                <div className={styles.confirm} role="group" aria-label={m.admin ? `Remove ${m.name} as admin` : `Make ${m.name} an admin`}>
                  <h4 className={styles.confirmTitle}>{m.admin ? `Remove ${m.name} as admin?` : `Make ${m.name} an admin?`}</h4>
                  <p>{m.admin ? `${m.name} stays in the group.` : `${m.name} will be able to change the group picture and name, and remove messages.`}</p>
                  <span className={styles.ask}>
                    <Button variant="primary" size="compact" pending={pending} onClick={() => run(() => setGroupAdmin(group.id, m.id, !m.admin))} phSafe>
                      {m.admin ? 'Remove as admin' : 'Make admin'}
                    </Button>
                    <Button variant="secondary" size="compact" onClick={() => setAsking(null)} disabled={pending} phSafe>
                      Cancel
                    </Button>
                  </span>
                </div>
              ) : (
                <>
                  <span className={styles.memberName}>
                    {m.name}
                    {m.admin ? <span className={styles.adminTag}>Admin</span> : null}
                  </span>
                  {group.archived ? null : asking === m.id ? (
                    <span className={styles.ask}>
                      <span className={styles.caption}>They lose the chat at once.</span>
                      <Button variant="secondary" size="compact" onClick={() => setAsking(null)} disabled={pending} phSafe>
                        Keep
                      </Button>
                      <Button variant="danger" size="compact" pending={pending} onClick={() => run(() => removeMember(group.id, m.id))} phSafe>
                        Remove
                      </Button>
                    </span>
                  ) : (
                    <span className={styles.ask}>
                      <Button variant="secondary" size="compact" onClick={() => setAsking(`admin:${m.id}`)} disabled={pending} phSafe>
                        {m.admin ? 'Remove as admin' : 'Make group admin'}
                      </Button>
                      <Button variant="quiet" size="compact" aria-label={`Remove ${m.name}`} onClick={() => setAsking(m.id)} disabled={pending}>
                        Remove
                      </Button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        {group.archived ? null : (
          <>
            <h3 className={styles.sectionTitle}>Add clients</h3>
            {room <= 0 ? (
              <p className={styles.caption}>This group is full.</p>
            ) : (
              <>
                <ClientPicker clients={group.others} picked={picked} onChange={setPicked} max={room} />
                <p className={styles.caption}>New members see messages from when they join.</p>
                <Button variant="secondary" disabled={toAdd.length === 0 || pending} disabledReason="Pick at least 1 client" onClick={() => run(() => addMembers(group.id, toAdd), () => setPicked(new Set()))} phSafe>
                  Add to group
                </Button>
              </>
            )}
            <h3 className={styles.sectionTitle}>Archive</h3>
            {asking === 'archive' ? (
              <span className={styles.ask}>
                <span className={styles.caption}>No one can post after this. It can’t be undone here.</span>
                <Button variant="secondary" size="compact" onClick={() => setAsking(null)} disabled={pending} phSafe>
                  Cancel
                </Button>
                <Button variant="danger" size="compact" pending={pending} onClick={() => run(() => archiveGroup(group.id), () => void ref.current?.close())} phSafe>
                  Archive
                </Button>
              </span>
            ) : (
              <Button variant="secondary" onClick={() => setAsking('archive')} disabled={pending} phSafe>
                Archive group…
              </Button>
            )}
          </>
        )}
      </div>
    </AdaptiveDialog>
  );
}
