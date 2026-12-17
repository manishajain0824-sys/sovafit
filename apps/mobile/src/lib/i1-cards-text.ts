// I1 client Today cards: every client-facing string in one place (ids C1-C9 in ~/sovafit-ops/plans/ecosystem/i1-wording.md).
// Pending Luis's sign-off: change the words here only. Neutral or positive; never a number the client is short of.

export const I1_TEXT = {
  trainingLabel: 'Training day', // C1
  trainingBody: 'Your target today is {kcal} kcal', // C2
  trainingNote: '{workout} is on the plan today. Plenty of fuel for it.', // C3
  trainingNoteNoName: 'Training is on the plan today. Plenty of fuel for it.', // C3 when the workout has no usable name
  trainingPrimary: "See today's targets", // C4
  trainingDismiss: 'Got it', // C4
  proteinLabel: 'Protein ideas for today', // C6
  proteinTitle: 'Easy ways to add some protein', // C7
  proteinAdd: 'Add to a meal', // C9
  proteinDismiss: 'Not today', // C9
} as const;

/** C8: a fixed list (never from the client's own numbers). Grams are approximate and shown, as the owner chose. */
export const PROTEIN_IDEAS: readonly { name: string; grams: number }[] = [
  { name: 'Greek yoghurt with berries', grams: 17 },
  { name: 'Eggs on wholegrain toast', grams: 14 },
  { name: 'Lentil soup with a side of cottage cheese', grams: 24 },
];

export const proteinIdeaAmount = (grams: number) => `about ${grams} g`;
