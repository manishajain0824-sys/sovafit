// Addresses of the assessment pages, shared by the tab, the report and Compare.

export const assessmentHref = (clientId: string, assessmentId: string) => `/clients/${clientId}/assessments/${assessmentId}`;

/** Compare (AS7) for one cycle. */
export const compareHref = (clientId: string, cycleId: string) => `/clients/${clientId}/assessments/compare/${cycleId}`;

/** Assessments › Corrective › Templates (AS11, moved from Library in AS3). */
export const TEMPLATES_HREF = '/assessments/corrective/templates';

/**
 * Where an assessment's run screens live and where closing them goes back to: a client's (their page's Limitations &
 * injuries tab) or an in-person one for someone not in the app yet (Assessments › In person, AS4). The run, the
 * Limitations & injuries step, Findings, the suggested workout and the report are the same screens for both.
 */
export type RunPaths = {
  /** `${base}/${assessmentId}` is the run (or the report once done). */
  base: string;
  home: string;
  homeLabel: string;
  /** Someone not in the app yet: the "New person" chip, and no day to put the suggested workout on (they need a client). */
  person: boolean;
};

export const clientRunPaths = (clientId: string, clientName: string): RunPaths => ({
  base: `/clients/${clientId}/assessments`,
  home: `/clients/${clientId}/limitations`,
  homeLabel: `${clientName} · Limitations & injuries`,
  person: false,
});

export const PERSON_RUN_PATHS: RunPaths = { base: '/assessments/run', home: '/assessments/in-person', homeLabel: 'Assessments · In person', person: true };

/** "John" from the one name an in-person assessment has. */
export const firstNameOf = (name: string): string => name.trim().split(/\s+/)[0] || 'Client';
