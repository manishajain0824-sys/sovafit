import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { PlanBuilder } from '../plan-builder';

export const metadata: Metadata = { title: 'New meal plan · Nutrition' };

export default async function NewMealPlanPage() {
  const { workspaceId } = await requireCoach();
  return <PlanBuilder detail={null} workspaceId={workspaceId} openAssignFor={null} />;
}
