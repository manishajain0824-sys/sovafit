import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { getMealPlan } from '@/lib/meal-plans';
import { PlanBuilder } from '../plan-builder';

export const metadata: Metadata = { title: 'Meal plan · Nutrition' };

export default async function MealPlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceId } = await requireCoach();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const plan = await getMealPlan(workspaceId, id);
  if (!plan) notFound();
  const assign = typeof sp.assign === 'string' ? sp.assign : null;
  return <PlanBuilder key={plan.updatedAt} detail={plan} workspaceId={workspaceId} openAssignFor={assign} />;
}
