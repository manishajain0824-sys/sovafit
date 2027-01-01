import { redirect } from 'next/navigation';

/** There is one kind of new recipe (31 Dec): old links and bookmarks to the quick recipe form land on it. */
export default function NewMealPage() {
  redirect('/nutrition/recipes/new');
}
