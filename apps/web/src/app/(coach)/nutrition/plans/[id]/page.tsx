import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { getMealPlan } from '@/lib/meal-plans';
import { PlanBuilder } from '../plan-builder';

export const metadata: Metadata = { title: 'Meal plan · Nutrition' };

/** `?assign=<client>` (from the client's Nutrition tab: Assign a plan / Replace plan) puts that client's chip in For. */
export default async function MealPlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceId } = await requireCoach();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const assign = typeof sp.assign === 'string' && /^[0-9a-f-]{36}$/i.test(sp.assign) ? sp.assign : null;
  const plan = await getMealPlan(workspaceId, id);
  if (!plan) notFound();
  // No key on the save time: a save that revalidates this page must not remount the builder (it would lose the step error, Try again and the added clients).
  return <PlanBuilder key={plan.id} detail={plan} clients={plan.clients} preselect={assign} />;
}
