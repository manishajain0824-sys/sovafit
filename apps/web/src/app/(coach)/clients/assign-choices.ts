/**
 * The Clients list's Assign (rows with nothing planned) is a short menu: a program, or a single workout on one day.
 * Each choice lands on the client's Training tab with that pop-up open (?add=, read by load-training.ts); the menu has
 * closed by then, so no pop-up opens on top of another (UI rules §5.4–5.5). Program comes first: it was the one Assign
 * did before, so Assign then Enter still does that.
 */
export type AssignChoice = { kind: 'program' | 'workout'; label: string; hint: string; href: string };

export function assignChoices(clientId: string): AssignChoice[] {
  const training = `/clients/${encodeURIComponent(clientId)}/training`;
  return [
    { kind: 'program', label: 'Program', hint: 'Several weeks of workouts at once', href: `${training}?add=program` },
    { kind: 'workout', label: 'Workout', hint: 'One workout on a day you pick', href: `${training}?add=workout` },
  ];
}
