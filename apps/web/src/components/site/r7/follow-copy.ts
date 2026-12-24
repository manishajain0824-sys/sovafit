// "Follow one client" on the home page: the five steps, in the words of the approved demo (24 Dec 2026).
// Dana is a sample client; every picture is a real Sovafit screen with made-up data.
export type FollowStep = {
  key: 'assess' | 'program' | 'track' | 'adapt' | 'grow';
  name: string;
  say: string;
  /** Picture name in public/site/home (`-dark` is the Dark twin). */
  pic: string;
  alt: string;
  /** The picture the tap shows (the app's own next screen); tapping again undoes it. */
  after?: { pic: string; alt: string };
};

export const FOLLOW_TITLE = 'Follow one client';
export const FOLLOW_SUB = 'Dana is a sample client. These are the real screens her coach uses, from the first test to the retest.';

export const FOLLOW_STEPS: readonly FollowStep[] = [
  {
    key: 'assess',
    name: 'Assess',
    say: 'Dana’s knees cave in when she squats. You confirm which muscles are tight or weak, left and right.',
    pic: 'fc-assess',
    alt: 'Dana’s assessment on the coach website: a back view of the body with tight and weak muscles marked',
  },
  {
    key: 'program',
    name: 'Program',
    say: 'Those muscles become her corrective workout. Change what you like, then assign it.',
    pic: 'fc-program',
    alt: 'Dana’s corrective workout in the builder: Bent-Knee Calf Stretch, Half-Kneeling Adductor Stretch, Side-Lying Hip Abduction and Step-Down, each with its sets and rest',
  },
  {
    key: 'track',
    name: 'Track',
    say: 'Tick off each set as she trains. Last time’s reps sit right above today’s.',
    pic: 'fc-track',
    alt: 'Logging Side-Lying Hip Abduction for Dana: last time 10 reps, sets 1 and 2 of 12 reps ticked, set 3 not yet, 6 of 10 sets done',
    after: {
      pic: 'fc-track-done',
      alt: 'Logging Side-Lying Hip Abduction for Dana: last time 10 reps, all three sets of 12 reps ticked, 7 of 10 sets done',
    },
  },
  {
    key: 'adapt',
    name: 'Adapt',
    say: 'Her left knee starts to hurt. Sovafit marks Step-Down to check with her, and Swap is one tap away.',
    pic: 'fc-adapt',
    alt: 'Dana’s workout with a note under Step-Down: Open left knee pain, check this exercise with Dana',
    after: {
      pic: 'fc-adapt-done',
      alt: 'Dana’s workout with Glute Bridge, 3 sets of 12, in place of Step-Down, and no note under it',
    },
  },
  {
    key: 'grow',
    name: 'Grow',
    say: 'Test her again and compare. Her movement score went from 63 to 87.',
    pic: 'fc-grow',
    alt: 'Compare, Initial 30 November and Retest 1 24 December: movement score 63 to 87, Fair to Great, with a body map for each test',
  },
];

/** The two pictures you can tap, by step index: what the hint says before and after, and the tap's own label. */
export const FOLLOW_TAPS: Record<number, { hint: [string, string]; label: [string, string] }> = {
  2: { hint: ['Try it: tap ✓ on set 3', '7 of 10 sets done'], label: ['Tick set 3', 'Untick set 3'] },
  3: { hint: ['Try it: tap the marked Swap', 'Step-Down is now Glute Bridge'], label: ['Swap Step-Down', 'Swap back to Step-Down'] },
};
