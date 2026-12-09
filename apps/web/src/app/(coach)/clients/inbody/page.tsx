import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { NotificationBell } from '../../notifications/bell';
import { ClientsTabs } from '../clients-tabs';
import { InbodyScreen } from './inbody-screen';
import styles from '../clients.module.css';

export const metadata: Metadata = { title: 'InBody scans · Clients' };

/** Clients › InBody scans: every client's latest scan, and each one's scan history (also under Assessments). */
export default async function ClientsInbodyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  return (
    <div className={styles.page}>
      <PageHeader title="Clients" action={<NotificationBell placement="phone" />} />
      <ClientsTabs current="/clients/inbody" />
      <InbodyScreen basePath="/clients/inbody" searchParams={searchParams} />
    </div>
  );
}
