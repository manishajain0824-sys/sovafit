import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { InbodyScreen } from '../../clients/inbody/inbody-screen';
import { AssessmentsTop } from '../top';
import styles from '../assessments.module.css';

export const metadata: Metadata = { title: 'InBody scans · Assessments' };

/** Assessments › InBody scans: the same screen as Clients › InBody scans (coach, Dec 8: reachable from both). */
export default async function AssessmentsInbodyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  return (
    <div className={styles.page}>
      <PageHeader title="Assessments" action={<NotificationBell placement="phone" />} />
      <AssessmentsTop current="inbody" />
      <InbodyScreen basePath="/assessments/inbody" searchParams={searchParams} />
    </div>
  );
}
