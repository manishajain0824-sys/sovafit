import { assessmentNeedsSomething, assessmentStatus, localToday } from '@caltracker/shared';
import { loadClientAssessments, loadInPersonGroups } from './data';
import { RunAssessment } from './run-assessment';
import { AssessmentsTabs, type AssessmentsTab } from './tabs';

/**
 * The top of every Assessments tab (AS2, AS3 note: "it stays on top of every tab"): "Run an assessment", then the tab
 * row. A server component, so each tab page (and the Corrective and Forms views that render it in their `tabs` slot)
 * gets it the same way.
 */
export async function AssessmentsTop({ current }: { current: AssessmentsTab }) {
  const [clients, people] = await Promise.all([loadClientAssessments(), loadInPersonGroups()]);
  const today = localToday('UTC');
  const needs = clients.filter((c) => assessmentNeedsSomething(assessmentStatus(c.cycles, today))).length;
  return (
    <>
      <RunAssessment />
      <AssessmentsTabs current={current} counts={{ clients: needs, inPerson: people.length }} />
    </>
  );
}
