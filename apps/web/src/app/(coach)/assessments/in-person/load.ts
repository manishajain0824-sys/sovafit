import { loadClientAssessments } from '../data';

/** A client in the Add to client picker, and whether they already have an Initial (then it goes under Past cycles). */
export type AddClientChoice = { id: string; firstName: string; lastName: string; joinedAt: string; hasInitial: boolean };

export async function loadAddToClientChoices(): Promise<{ clients: AddClientChoice[] }> {
  const clients = await loadClientAssessments();
  return {
    clients: clients.map((c) => ({
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName,
      joinedAt: c.joinedAt,
      // The same rule as the database (attach_in_person_assessment): any Initial, finished or not.
      hasInitial: c.cycles.some((cy) => cy.assessments.some((a) => a.slot === 'initial')),
    })),
  };
}
