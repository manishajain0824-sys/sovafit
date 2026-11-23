'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatPlainDay, localDateOf, type FormAnswers, type FormDoc } from '@caltracker/shared';
import { Button } from '@/components/ui';
import { AnswerList } from '@/components/forms/answer-list';
import { AddToClientDialog } from '@/components/forms/add-to-client-dialog';
import { CheckIcon } from '@/components/forms/form-icons';
import type { SendClient } from '@/components/forms/send-form-dialog';
import styles from './fill.module.css';

/** A finished Not linked form (QN10): read-only answers and Add to client. */
export function FilledDone({
  formId,
  name,
  personName,
  createdAt,
  doc,
  answers,
  clients,
}: {
  formId: string;
  name: string;
  personName: string;
  createdAt: string;
  doc: FormDoc;
  answers: FormAnswers;
  clients: SendClient[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  return (
    <div className={styles.page}>
      <Link href="/assessments/forms?view=filled" className={styles.back}>
        ‹ Forms
      </Link>
      <div className={styles.head}>
        <h1 className={styles.title}>{name}</h1>
        <Button variant="primary" size="compact" onClick={() => setAdding(true)} phSafe>
          Add to client…
        </Button>
      </div>
      <p className={styles.person}>
        <b>{personName}</b>
        <span className={styles.notLinked}>Not linked</span>
        <span className={styles.by} suppressHydrationWarning>{`· filled by you, in person · ${formatPlainDay(localDateOf(createdAt))}`}</span>
        <span className={styles.by}>
          <CheckIcon size={12} /> Complete
        </span>
      </p>
      <AnswerList doc={doc} answers={answers} />
      {adding ? (
        <AddToClientDialog
          formId={formId}
          subtitle={`${name} · ${formatPlainDay(localDateOf(createdAt))}`}
          clients={clients}
          onClose={() => setAdding(false)}
          onAdded={(client) => router.push(`/clients/${client.id}/forms/${formId}?added=1`)}
        />
      ) : null}
    </div>
  );
}
