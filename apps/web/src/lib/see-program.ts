/**
 * The Training tab's "See program" (#41): nothing with no program assigned, straight to the program with one, and a
 * short picker with more (or when the one program has been deleted since: the picker still names it).
 */
export function seeProgramTarget(assignments: readonly { id: string; programId: string | null }[]): { kind: 'none' } | { kind: 'link'; href: string } | { kind: 'pick' } {
  if (assignments.length === 0) return { kind: 'none' };
  const [only] = assignments;
  if (assignments.length === 1 && only?.programId) return { kind: 'link', href: `/programs/${only.programId}` };
  return { kind: 'pick' };
}
