import type { FormDoc, FormOption, FormQuestion, FormQuestionType } from './schema';

/**
 * The ready-made "Initial client interview" (board QN4): 4 sections, 33 questions, about 10 minutes. Every workspace
 * gets a copy (the newest supabase migration that defines private.form_ready_made_doc() seeds it from the JSON of this
 * document; a test keeps the two the same). Almost every question is chips; text boxes only where words matter. A Yes on medical conditions,
 * medication or pain is flagged for the coach, each with a follow-up.
 */

export const INITIAL_INTERVIEW_NAME = 'Initial client interview';

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\+/g, 'plus')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);

const opts = (labels: readonly string[]): FormOption[] => labels.map((label) => ({ id: slug(label) || 'n', label }));

type Q = Omit<FormQuestion, 'required' | 'options'> & { required?: boolean; options?: readonly string[] };
const q = (id: string, title: string, type: FormQuestionType, more: Partial<Q> = {}): FormQuestion => {
  const { options, required, ...rest } = more;
  return {
    id,
    title,
    type,
    required: required ?? false,
    ...(options ? { options: opts(options) } : {}),
    ...rest,
  };
};

const GOALS = ['Lose fat', 'Build muscle', 'Get stronger', 'Get fitter', 'Move without pain', 'Sport', 'Feel better'];
const SCALE = { minLabel: 'Not at all', maxLabel: 'Very' };

export const INITIAL_INTERVIEW: FormDoc = {
  v: 1,
  sections: [
    {
      id: 'goals',
      title: 'Goals & Motivation',
      short: 'Goals',
      questions: [
        // Pick several since 20261224010000_forms_main_goal_pick_several.sql (it was pick one).
        q('main_goal', 'Main goal', 'multi', { options: GOALS, other: true, required: true }),
        q('other_goals', 'Other goals', 'multi', { options: GOALS, other: true }),
        q('why', 'Why does it matter to you?', 'text', { short: 'Why it matters' }),
        q('in_months', 'What would you like to see in 3–6 months?', 'text', { required: true, short: 'In 3–6 months' }),
        q('importance', 'How important is this right now?', 'rating', { required: true, short: 'Importance', ...SCALE }),
        q('confidence', 'How confident are you?', 'rating', { required: true, short: 'Confidence', ...SCALE }),
      ],
    },
    {
      id: 'exercise',
      title: 'Exercise History & Preferences',
      short: 'Exercise',
      questions: [
        q('gym_experience', 'Gym experience', 'single', { options: ['New to it', 'Under 1 year', '1–3 years', '3+ years'], required: true }),
        q('outside_gym', 'Activities outside the gym', 'multi', {
          options: ['Walking', 'Running', 'Cycling', 'Swimming', 'Hiking', 'Yoga', 'Sports', 'Pilates'],
          other: true,
          short: 'Outside the gym',
        }),
        q('styles', 'Styles you enjoy', 'multi', {
          options: ['Weights', 'Machines', 'Classes', 'Cardio', 'HIIT', 'Bodyweight', 'Mobility'],
          other: true,
          short: 'Styles',
        }),
        q('likes', 'Exercises you like', 'text', { short: 'Likes' }),
        q('dislikes', 'Exercises you dislike', 'text', { short: 'Dislikes' }),
        q('recent_training', 'Last 3 months, how often did you train?', 'single', {
          options: ['Rarely', '1–2 days a week', '3–4 days', '5+ days'],
          required: true,
          short: 'Last 3 months',
        }),
      ],
    },
    {
      id: 'barriers',
      title: 'Barriers & Expectations',
      short: 'Barriers',
      questions: [
        q('past_barriers', 'What got in the way before?', 'multi', {
          options: ['Time', 'Work', 'Family', 'Motivation', 'Injury', 'Cost', 'Travel', 'Not sure what to do'],
          other: true,
          short: 'What got in the way',
        }),
        q('days', 'Days a week you can really train', 'single', { options: ['1', '2', '3', '4', '5', '6', '7'], required: true, short: 'Days a week' }),
        q('want_from_coach', 'What do you want from me?', 'multi', {
          options: ['A plan', 'Technique', 'Accountability', 'Food help', 'Motivation', 'Learning'],
          other: true,
          required: true,
          short: 'Wants from you',
        }),
        q('coaching_style', 'Coaching style', 'single', { options: ['Gentle', 'Balanced', 'Push me hard'], required: true }),
        q('check_ins', 'Check-ins', 'single', { options: ['Weekly', 'A few times a week', 'Only when needed'] }),
      ],
    },
    {
      id: 'health',
      title: 'Health & Lifestyle',
      short: 'Health',
      questions: [
        q('occupation', 'Occupation', 'text'),
        q('work_activity', 'Activity at work', 'single', { options: ['Mostly sitting', 'Mixed', 'On my feet', 'Physical work'], required: true }),
        q('sleep', 'Sleep per night', 'slider', { min: 4, max: 12, step: 0.5, unit: 'h', short: 'Sleep' }),
        q('sleep_quality', 'Sleep quality', 'single', { options: ['Poor', 'Fair', 'Good', 'Great'] }),
        q('stress', 'Stress lately', 'rating', { short: 'Stress', minLabel: 'None', maxLabel: 'Very high' }),
        q('food_habits', 'Food habits', 'multi', {
          options: ['Regular meals', 'Skip breakfast', 'Takeaway often', 'Snack a lot', 'Vegetarian / vegan'],
          other: true,
        }),
        q('alcohol', 'Alcohol', 'single', { options: ['None', '1–3 a week', '4–7 a week', '8+ a week'] }),
        q('nicotine', 'Nicotine', 'single', { options: ['No', 'Smoke', 'Vape', 'Quit'] }),
        q('medical', 'Any medical conditions?', 'yesno', { required: true, flag: true, short: 'Medical conditions' }),
        q('medical_which', 'Which ones?', 'multi', {
          options: ['High blood pressure', 'Diabetes', 'Asthma', 'Heart', 'Thyroid', 'Arthritis'],
          other: true,
          showIf: { questionId: 'medical', equals: 'yes' },
          short: 'Conditions',
        }),
        q('medication', 'Taking any medication?', 'yesno', { required: true, flag: true, short: 'Medication' }),
        q('medication_which', 'Which ones?', 'text', { showIf: { questionId: 'medication', equals: 'yes' }, short: 'Which medication' }),
        q('surgeries', 'Past surgeries or injuries?', 'yesno', { required: true, short: 'Surgeries / injuries' }),
        q('pain', 'Any pain or limits right now?', 'yesno', { required: true, flag: true, short: 'Pain or limits now' }),
        q('pain_where', 'Where?', 'multi', {
          options: ['Neck', 'Shoulder', 'Back', 'Hip', 'Knee', 'Ankle', 'Wrist'],
          other: true,
          showIf: { questionId: 'pain', equals: 'yes' },
          short: 'Where',
        }),
        q('family_history', 'Family history', 'multi', {
          options: ['Heart disease', 'Diabetes', 'High blood pressure', 'None'],
          other: true,
        }),
      ],
    },
  ],
};
