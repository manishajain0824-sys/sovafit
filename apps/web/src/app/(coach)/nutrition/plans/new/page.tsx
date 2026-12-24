import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { listAssignClients } from '@/lib/meal-plans';
import { PlanBuilder } from '../plan-builder';

export const metadata: Metadata = { title: 'New meal plan · Nutrition' };

export default async function NewMealPlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceId } = await requireCoach();
  const sp = await searchParams;
  const assign = typeof sp.assign === 'string' && /^[0-9a-f-]{36}$/i.test(sp.assign) ? sp.assign : null;
  const clients = await listAssignClients(workspaceId);
  return <PlanBuilder detail={null} clients={clients} preselect={assign} />;
}
