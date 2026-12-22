import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { getMealPlan, listAssignClients } from '@/lib/meal-plans';
import { PlanBuilder } from '../plan-builder';

export const metadata: Metadata = { title: 'Meal plan · Nutrition' };

export default async function MealPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId } = await requireCoach();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const plan = await getMealPlan(workspaceId, id);
  if (!plan) notFound();
  const clients = await listAssignClients(workspaceId);
  return <PlanBuilder key={plan.updatedAt} detail={plan} clients={clients} />;
}
