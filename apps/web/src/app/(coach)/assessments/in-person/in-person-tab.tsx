'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { formatPlainDayMonthInYear, localDateOf, smartFilter, type ErrorCode } from '@caltracker/shared';
import { MoreMenu } from '@/components/more-menu';
import { initialsOf } from '@/components/forms/client-pick';
import { AdaptiveDialog, Button, Chip, ErrorText, ListRow, RowList, SearchBox, SearchEmpty, useSearchQuery, type AdaptiveDialogHandle } from '@/components/ui';
import { useLocalToday } from '@/lib/local-today';
import { useMediaQuery } from '@/lib/use-media-query';
import { PERSON_RUN_PATHS } from '../../clients/[clientId]/assessments/links';
import { deleteInPersonAssessment } from '../actions';
import type { InPersonGroup } from '../data';
import { AddToClientButton } from './add-to-client';
import type { AddClientChoice } from './load';
import styles from '../assessments.module.css';

/**
 * In person (AS3): one row per person not linked yet (not per item), "Not linked", what was done and when, and Add to
 * client, which moves everything saved under the name at once (AS5). An assessment still running shows Resume.
 */
export function InPersonTab({ people, clients, openFor = null }: { people: InPersonGroup[]; clients: AddClientChoice[]; /** ?add=<assessment id> (Home's "Add", AS6): its Add to client opens. */ openFor?: string | null }) {
  const router = useRouter();
  const today = useLocalToday();
  const phone = useMediaQuery('(max-width: 599.98px)');
  const { query, setQuery, debounced } = useSearchQuery({ urlParam: 'q' });
  const [error, setError] = useState<ErrorCode | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string; on: string } | null>(null);
  const shown = debounced.trim() ? smartFilter(people, debounced, (p) => p.name) : people;
  const day = (iso: string) => formatPlainDayMonthInYear(iso, today);

  const what = (p: InPersonGroup) => {
    const parts = [
      ...p.assessments.map((a) => (a.status === 'draft' ? 'Initial · in progress' : 'Initial')),
      ...p.forms.map((f) => f.name),
    ];
    const dates = [...p.assessments.map((a) => a.assessedOn), ...p.forms.map((f) => localDateOf(f.createdAt))].sort();
    const newest = dates[dates.length - 1];
    return `${parts.join(' · ')}${newest ? ` · ${day(newest)}` : ''}`;
  };

  return (
    <div className={styles.page}>
      {people.length > 0 ? <SearchBox value={query} onChange={setQuery} label="Search people" placeholder="Search people" /> : null}
      {error ? <ErrorText code={error} /> : null}
      {people.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>Nobody here yet</p>
          <p className={styles.caption}>Type a name in Run an assessment to assess someone who isn’t in the app yet.</p>
        </div>
      ) : shown.length === 0 ? (
        <SearchEmpty things="people" query={query} onClear={() => setQuery('')} />
      ) : (
        <RowList aria-label="People not linked yet" data-testid="in-person-list">
          {shown.map((p) => {
            const draft = p.assessments.find((a) => a.status === 'draft');
            const first = p.assessments.find((a) => a.status === 'done') ?? draft;
            const [firstName = '', ...rest] = p.name.split(' ');
            return (
              <ListRow
                key={p.key}
                href={first ? `${PERSON_RUN_PATHS.base}/${first.id}` : p.forms[0] ? `/assessments/forms/filled/${p.forms[0].id}` : undefined}
                leading={
                  <span className={styles.avatar} aria-hidden="true">
                    {initialsOf(firstName, rest.join(' '))}
                  </span>
                }
                title={<span className={styles.rowName}>{p.name}</span>}
                meta={
                  <span className={styles.meta}>
                    <Chip tone="neutral" phSafe>
                      {draft ? 'In progress' : 'Not linked'}
                    </Chip>
                    <span className={styles.when} suppressHydrationWarning>
                      {what(p)}
                    </span>
                  </span>
                }
                action={
                  <AddToClientButton
                    person={{ name: p.name, assessments: p.assessments, forms: p.forms }}
                    clients={clients}
                    label={phone ? 'Add' : 'Add to client'}
                    initialOpen={openFor !== null && p.assessments.some((a) => a.id === openFor)}
                  />
                }
                more={
                  <MoreMenu
                    label={`More for ${p.name}`}
                    items={[
                      ...p.assessments.map((a) => ({
                        label: a.status === 'draft' ? 'Resume assessment' : `Open assessment · ${day(a.assessedOn)}`,
                        onSelect: () => router.push(`${PERSON_RUN_PATHS.base}/${a.id}`),
                      })),
                      ...p.forms.map((f) => ({ label: `Open ${f.name}`, onSelect: () => router.push(`/assessments/forms/filled/${f.id}`) })),
                      ...p.assessments.map((a) => ({
                        label: `Delete assessment · ${day(a.assessedOn)}…`,
                        danger: true,
                        onSelect: () => setDeleting({ id: a.id, name: p.name, on: a.assessedOn }),
                      })),
                    ]}
                  />
                }
                itemProps={{ 'data-testid': 'in-person-row' }}
              />
            );
          })}
        </RowList>
      )}
      {deleting ? (
        <ConfirmDelete
          title={`Delete ${deleting.name}’s assessment?`}
          body={`The Initial of ${day(deleting.on)}, with its results, findings and limitations, is deleted. This can’t be undone.`}
          onConfirm={async () => {
            const r = await deleteInPersonAssessment(deleting.id);
            if (!r.ok) setError(r.code);
            router.refresh();
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}
      <p className={styles.footNote} data-ph-safe="">
        People you assessed or interviewed who aren’t clients yet. Add them when they join.
      </p>
    </div>
  );
}

/** UI rules §10: the confirm names the thing, says it can't be undone; Cancel and a red "Delete assessment". */
function ConfirmDelete({ title, body, onConfirm, onClose }: { title: string; body: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [pending, setPending] = useState(false);
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="delete-in-person"
      title={title}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button
            variant="danger"
            pending={pending}
            phSafe
            onClick={() => {
              setPending(true);
              void onConfirm().then(() => ref.current?.close());
            }}
          >
            Delete assessment
          </Button>
        </>
      }
    >
      <p className={styles.caption}>{body}</p>
    </AdaptiveDialog>
  );
}
