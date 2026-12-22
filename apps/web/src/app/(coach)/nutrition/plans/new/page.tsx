import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { listAssignClients } from '@/lib/meal-plans';
import { PlanBuilder } from '../plan-builder';

export const metadata: Metadata = { title: 'New meal plan · Nutrition' };

export default async function NewMealPlanPage() {
  const { workspaceId } = await requireCoach();
  const clients = await listAssignClients(workspaceId);
  return <PlanBuilder detail={null} clients={clients} />;
}
