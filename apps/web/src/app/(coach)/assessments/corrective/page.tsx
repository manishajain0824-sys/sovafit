import { redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';

/** Assessments › Corrective lands on its first section, the templates (AS3); the corrective exercises are next to it. */
export default async function CorrectivePage() {
  await requireCoach();
  redirect('/assessments/corrective/templates');
}
