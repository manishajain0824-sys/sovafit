'use client';

import { useRouter } from 'next/navigation';
import { MoreMenu } from '@/components/more-menu';
import { buttonClassName } from '@/components/ui';

/** "+ New" on the recipe list: a recipe made from ingredients, or a quick recipe (a name and its calories). */
export function NewRecipeMenu() {
  const router = useRouter();
  return (
    <MoreMenu
      label="New recipe"
      trigger={{ text: '+ New', className: buttonClassName('create') }}
      items={[
        { label: 'Recipe', onSelect: () => router.push('/nutrition/recipes/new') },
        { label: 'Quick recipe', onSelect: () => router.push('/meals/new') },
      ]}
      sheetOnPhone
    />
  );
}
