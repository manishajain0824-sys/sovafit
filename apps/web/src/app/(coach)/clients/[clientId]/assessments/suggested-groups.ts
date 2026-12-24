import {
  confirmedGroups,
  exerciseOptions,
  observedFindings,
  suggestFromFindings,
  type ClientFlag,
  type CorrectiveChoice,
  type OptionGroup,
  type StoredMark,
} from '@caltracker/shared';
import type { AssessmentDetail } from './load';

/** The two groups of the suggested workout, in its order (Final A). */
export const SECTION_NAMES = { over: 'Release and stretch', under: 'Strengthen' } as const;

/** Each confirmed muscle with its exercises: the same for the Suggested workout screen and the report's card. */
export function assessmentOptionGroups(
  assessment: Pick<AssessmentDetail, 'tests'>,
  marks: readonly StoredMark[],
  choices: { coach: readonly CorrectiveChoice[]; builtins: readonly CorrectiveChoice[] },
  labels: Readonly<Record<string, string>>,
  flags: readonly ClientFlag[],
): OptionGroup[] {
  const findings = observedFindings(assessment.tests.map((t) => ({ definition: t.definition, status: t.entry.status, results: t.entry.results })));
  const order = [...new Set(suggestFromFindings(findings).map((s) => s.muscleId))];
  return exerciseOptions(confirmedGroups(marks, order), choices.coach, choices.builtins, labels, flags);
}
