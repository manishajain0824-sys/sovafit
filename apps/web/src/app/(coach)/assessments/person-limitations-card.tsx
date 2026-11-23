'use client';

import type { ClientFlag } from '@caltracker/shared';
import { FlagsCard } from '@/components/flags/flags-card';
import { useLocalToday } from '@/lib/local-today';

/** The report's Limitations & injuries for someone not in the app yet: the flags noted in this assessment (AS4). */
export function PersonLimitationsCard({ assessmentId, personName, flags }: { assessmentId: string; personName: string; flags: ClientFlag[] }) {
  const today = useLocalToday();
  return <FlagsCard clientId={null} assessmentId={assessmentId} clientName={personName} flags={flags} readOnly={false} today={today} />;
}
