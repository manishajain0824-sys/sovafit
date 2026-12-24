'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  SLOT_LABELS,
  assessmentStatus,
  assessmentStatusLabel,
  compareAssessmentNeed,
  cycleView,
  diffDays,
  formatPlainDayMonthInYear,
  localDateOf,
  nextAssessment,
  smartFilter,
  type AssessmentSlot,
  type AssessmentStatus,
} from '@caltracker/shared';
import { MoreMenu } from '@/components/more-menu';
import { initialsOf } from '@/components/forms/client-pick';
import { Button, Chip, ListRow, RowList, SearchBox, SearchEmpty, useSearchQuery, type ChipTone } from '@/components/ui';
import { useLocalToday } from '@/lib/local-today';
import { useMediaQuery } from '@/lib/use-media-query';
import { compareHref } from '../clients/[clientId]/assessments/links';
import type { AssessmentTemplate, LibraryTest } from '../clients/[clientId]/assessments/load';
import { StartDialog } from '../clients/[clientId]/assessments/start-dialog';
import { retestDefaultKeys } from './actions';
import type { ClientAssessments } from './data';
import styles from './assessments.module.css';

const TONE: Record<AssessmentStatus['kind'], ChipTone> = { initial_not_done: 'warning', due: 'warning', in_progress: 'info', coming_up: 'neutral', done: 'success' };

/** The status as a text chip (never colour alone, AS2 note 4). */
export function StatusChip({ status }: { status: AssessmentStatus }) {
  return (
    <Chip tone={TONE[status.kind]} phSafe>
      {assessmentStatusLabel(status)}
    </Chip>
  );
}

type Starting = { client: { id: string; name: string }; slot: AssessmentSlot; newCycle: boolean; keys: string[] };

/**
 * Assessments › Clients (AS2): one row per client, sorted by what needs doing (Initial not done → Retest due → in
 * progress → coming up → done), with one quiet button that opens the same flow as the client page (Start Initial,
 * Start Retest 1, Resume) and ⋯ (Open client, Compare). Smart search; a table with column names on a desktop.
 */
export function ClientsTab({ clients, library, templates }: { clients: ClientAssessments[]; library: LibraryTest[]; templates: AssessmentTemplate[] }) {
  const router = useRouter();
  const today = useLocalToday();
  const phone = useMediaQuery('(max-width: 599.98px)');
  const { query, setQuery, debounced } = useSearchQuery({ urlParam: 'q' });
  const [starting, setStarting] = useState<Starting | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const day = (iso: string) => formatPlainDayMonthInYear(iso, today);

  const rows = useMemo(
    () =>
      clients
        .map((c) => ({ ...c, name: `${c.firstName} ${c.lastName}`.trim(), status: assessmentStatus(c.cycles, today), view: cycleView(c.cycles) }))
        .sort((a, b) => compareAssessmentNeed(a.status, b.status) || a.name.localeCompare(b.name)),
    [clients, today],
  );
  const shown = debounced.trim() ? smartFilter(rows, debounced, (r) => r.name) : rows;

  function last(r: (typeof rows)[number]): string {
    const s = r.status;
    switch (s.kind) {
      case 'initial_not_done': {
        if (!r.joinedAt) return '';
        const ago = diffDays(localDateOf(r.joinedAt), today);
        return ago <= 0 ? 'Joined today' : `Joined ${ago} ${ago === 1 ? 'day' : 'days'} ago`;
      }
      case 'in_progress': {
        const started = s.startedOn === today ? 'Started today' : `Started ${day(s.startedOn)}`;
        return r.draftProgress ? `${started} · ${r.draftProgress.done} of ${r.draftProgress.total}` : started;
      }
      case 'due':
      case 'coming_up':
        return `Initial ${day(s.initialOn)}`;
      case 'done':
        return day(s.on);
    }
  }

  async function act(r: (typeof rows)[number]) {
    const next = nextAssessment(r.cycles);
    if (next.kind === 'resume') {
      router.push(`/clients/${r.id}/assessments/${next.assessmentId}`);
      return;
    }
    setBusy(r.id);
    try {
      const keys = next.slot !== 'initial' && r.view.current ? await retestDefaultKeys(r.view.current.id) : [];
      setStarting({ client: { id: r.id, name: r.name }, slot: next.slot, newCycle: next.newCycle, keys });
    } finally {
      setBusy(null);
    }
  }

  const actionFor = (r: (typeof rows)[number]) => {
    const s = r.status;
    if (s.kind === 'in_progress') return { label: 'Resume', aria: `Resume ${SLOT_LABELS[s.slot]} for ${r.name}` };
    if (s.kind === 'initial_not_done') return { label: phone ? 'Start' : 'Start Initial', aria: `Start Initial for ${r.name}` };
    if (s.kind === 'due') return { label: phone ? 'Start' : `Start ${SLOT_LABELS[s.slot]}`, aria: `Start ${SLOT_LABELS[s.slot]} for ${r.name}` };
    return null;
  };

  if (clients.length === 0) {
    return (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>No clients yet</p>
        <p className={styles.caption}>Invite them from Clients. To assess someone before they join, type their name in Run an assessment.</p>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {/* With 8 clients or fewer the box is for phones and iPads only: CSS hides it on a desktop (display:none, so it is out of the Tab order and away from screen readers too). The server draws the same page, so nothing jumps when it loads. */}
      <SearchBox className={clients.length > 8 ? undefined : styles.searchNotDesktop} value={query} onChange={setQuery} label="Search clients" placeholder="Search clients" />
      {shown.length === 0 ? (
        <SearchEmpty things="clients" query={query} onClear={() => setQuery('')} />
      ) : (
        <RowList aria-label="Clients" className={styles.clientRows} columns={['Client', 'Assessment', 'Last']} data-testid="assessment-clients">
          {shown.map((r) => {
            const a = actionFor(r);
            const lastText = last(r);
            const done = r.view.current?.assessments.filter((x) => x.status === 'done').length ?? 0;
            return (
              <ListRow
                key={r.id}
                href={`/clients/${r.id}/limitations`}
                leading={
                  <span className={styles.avatar} aria-hidden="true">
                    {initialsOf(r.firstName, r.lastName)}
                  </span>
                }
                title={<span className={styles.rowName}>{r.name}</span>}
                meta={
                  <span className={styles.meta}>
                    <StatusChip status={r.status} />
                    {lastText ? <span className={styles.when} suppressHydrationWarning>{lastText}</span> : null}
                  </span>
                }
                cells={[<StatusChip key="s" status={r.status} />, <span key="l" suppressHydrationWarning>{lastText}</span>]}
                action={
                  a ? (
                    <Button variant="quiet" size="compact" onClick={() => void act(r)} pending={busy === r.id} aria-label={a.aria} data-testid="client-assessment-action">
                      {a.label}
                    </Button>
                  ) : undefined
                }
                more={
                  <MoreMenu
                    label={`More for ${r.name}`}
                    items={[
                      { label: 'Open client', onSelect: () => router.push(`/clients/${r.id}/limitations`) },
                      ...(done >= 2 && r.view.current ? [{ label: 'Compare', onSelect: () => router.push(compareHref(r.id, r.view.current!.id)) }] : []),
                    ]}
                  />
                }
                itemProps={{ 'data-testid': 'assessment-client-row' }}
              />
            );
          })}
        </RowList>
      )}
      {starting ? (
        <StartDialog
          client={starting.client}
          slot={starting.slot}
          newCycle={starting.newCycle}
          library={library}
          templates={templates}
          defaultKeys={starting.keys}
          onClose={() => setStarting(null)}
        />
      ) : null}
    </div>
  );
}
