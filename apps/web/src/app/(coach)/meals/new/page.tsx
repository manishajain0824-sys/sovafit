import { redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';

/** There is one kind of new recipe (31 Dec): old links and bookmarks to the quick recipe form land on it. */
export default async function NewMealPage() {
  await requireCoach();
  redirect('/nutrition/recipes/new');
}
