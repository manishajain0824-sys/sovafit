import type { Database } from '@caltracker/shared';
import type { MealRecord } from './food-queue';

type MealRow = Database['public']['Tables']['meals']['Row'];

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

export function toMealRecord(r: Pick<MealRow, 'id' | 'workspace_id' | 'eaten_at' | 'eaten_on' | 'name' | 'note' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'photo_path' | 'photo_thumb_path' | 'photo_width' | 'photo_height' | 'coach_meal_id'> & { meal_items?: { name: string; position: number }[] | null }): MealRecord {
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    eatenAt: r.eaten_at,
    eatenOn: r.eaten_on,
    name: r.name,
    note: r.note,
    macros: { calories: num(r.calories), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g) },
    photo:
      r.photo_path && r.photo_thumb_path
        ? { path: r.photo_path, thumbPath: r.photo_thumb_path, width: r.photo_width ?? 0, height: r.photo_height ?? 0 }
        : null,
    coachMealId: r.coach_meal_id,
    ...(r.meal_items ? { hasItems: r.meal_items.length > 0, foodNames: [...r.meal_items].sort((a, b) => a.position - b.position).map((i) => i.name.trim()) } : {}),
  };
}
