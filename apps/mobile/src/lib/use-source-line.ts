import { useCallback, useState } from 'react';
import { fetchSourceLine } from './shared-recipes-api';
import { useFocusEffect } from './use-focus-effect';

/** "Shared by <name>" under a copy I saved from someone's share; null for any other recipe (or without a connection). */
export function useSourceLine(recipeId: string | null): string | null {
  const [line, setLine] = useState<{ id: string; text: string | null } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!recipeId) return;
      let alive = true;
      void fetchSourceLine(recipeId)
        .then((text) => alive && setLine({ id: recipeId, text }))
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [recipeId]),
  );
  return line && line.id === recipeId ? line.text : null;
}
