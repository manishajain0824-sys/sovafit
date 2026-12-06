import { assessmentStatus, assessmentStatusLabel, cycleView, nextAssessment, type CycleSummary, type IsoDate } from '@caltracker/shared';
import type { HeroClient } from './run-hero';

/**
 * "Run an assessment"'s clients from their cycles (`today`: the day their status is worked out for). Plain (no
 * 'use client'): the server box (run-assessment.tsx) and Home in the browser (lib/home-data.ts) both call it.
 */
export function heroClients(clients: { id: string; firstName: string; lastName: string; cycles: CycleSummary[] }[], today: IsoDate): HeroClient[] {
  return clients.map((c) => ({
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    status: assessmentStatusLabel(assessmentStatus(c.cycles, today)),
    next: nextAssessment(c.cycles),
    currentCycleId: cycleView(c.cycles).current?.id ?? null,
  }));
}
