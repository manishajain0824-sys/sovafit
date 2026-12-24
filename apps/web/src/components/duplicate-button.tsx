'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { duplicateProgram } from '@/app/(coach)/programs/actions';
import { duplicateWorkout } from '@/app/(coach)/workouts/actions';
import { failureCode } from '@/lib/action-errors';

/** Duplicate's work, for a button or a menu item: run() makes the copy and opens it; error is set when it fails. */
export function useDuplicate(kind: 'workout' | 'program', id: string) {
  const router = useRouter();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function run() {
    setError(null);
    startTransition(async () => {
      try {
        const outcome = kind === 'workout' ? await duplicateWorkout(id) : await duplicateProgram(id);
        if (!outcome.ok) {
          setError(outcome.code);
          return;
        }
        router.push(kind === 'workout' ? `/workouts/${outcome.id}` : `/programs/${outcome.id}?copied=1`);
      } catch (e) {
        setError(failureCode(e, 'copy_offline'));
      }
    });
  }
  return { run, pending, error };
}
