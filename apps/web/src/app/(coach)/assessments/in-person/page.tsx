import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { loadInPersonGroups } from '../data';
import { AssessmentsTop } from '../top';
import { InPersonTab } from './in-person-tab';
import { loadAddToClientChoices } from './load';
import styles from '../assessments.module.css';

export const metadata: Metadata = { title: 'In person · Assessments' };

/** Assessments › In person (AS3): people assessed or interviewed who aren't clients yet, with Add to client. */
export default async function InPersonPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const add = (await searchParams).add;
  const [people, choices] = await Promise.all([loadInPersonGroups(), loadAddToClientChoices()]);
  return (
    <div className={styles.page}>
      <PageHeader title="Assessments" />
      <AssessmentsTop current="in-person" />
      <InPersonTab people={people} clients={choices.clients} openFor={typeof add === 'string' ? add : null} />
    </div>
  );
}
