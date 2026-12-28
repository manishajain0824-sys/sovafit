// The explanation sheet a set's tag opens in the workout log (tap W, ↓ Drop, or a set to failure).
export type TagInfo = { title: string; subtitle?: string; lines: string[]; testID: string };

export const TAG_INFO: Record<'warmup' | 'drop' | 'failure', TagInfo> = {
  warmup: {
    title: 'W · Warm-up set',
    lines: ['A lighter set to get ready. It counts towards your total weight lifted.'],
    testID: 'tag-info',
  },
  drop: {
    title: '↓ Drop set',
    lines: [
      'Straight after the set above, lower the weight and keep going. No rest in between.',
      'To failure: do as many reps as you can with good form, then type them in.',
    ],
    testID: 'tag-info',
  },
  failure: {
    title: 'To failure',
    lines: [
      'Keep going until you can’t do another rep with good form.',
      'Type the reps you got, then tick it.',
    ],
    testID: 'tag-info',
  },
};
