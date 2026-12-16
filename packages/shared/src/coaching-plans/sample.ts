import type { PlanDoc, PlanFeature, PlanPackage } from './types';

/**
 * The sample presentation ("Start from sample"), the reference design: Essential, Complete and Elite with the 1:1 and
 * 1:2 options. Only the brand name is the coach's own. `newId` makes the row ids (crypto.randomUUID in the browser).
 */
export function sampleCoachingPlan(brandName: string, newId: () => string): PlanDoc {
  const f = (icon_key: string, title: string, description: string): PlanFeature => ({ id: newId(), icon_key, title, description });
  const pkg = (p: Omit<PlanPackage, 'id'>): PlanPackage => ({ id: newId(), ...p });
  const essential = pkg({
    name: 'Essential', subtitle: 'The basics', icon_key: 'dumbbell', includes_label: '', emphasis: 'quiet',
    features: [
      f('map-pin', 'On-site personal training', 'Train with your coach, in person.'),
      f('smartphone', 'Access to coaching app', 'Track your workouts and macros in one place.'),
      f('clipboard-check', 'Personalized on-site training program', 'A custom workout plan created by your coach and followed during your coached sessions. Additional independent workouts are not included.'),
    ],
  });
  const complete = pkg({
    name: 'Complete', subtitle: 'Structure & progress', icon_key: 'clipboard-check', includes_label: 'All in Essential, plus:', emphasis: 'outline',
    features: [
      f('house', 'Home workout plan', 'A personalized plan for the days you train on your own.'),
      f('layers', 'Extra workouts to choose from', 'Additional options for independent training.'),
      f('bar-chart', 'Goal and progress tracking', 'Monitor your progress toward your goals.'),
      f('calendar-check', 'Biweekly workout check-ins', 'Program adherence, guidance, and adjustments.'),
      f('apple', 'Basic nutrition coaching', 'Calorie and macro targets only.'),
      f('utensils', 'Calorie and macro tracking tool', 'Log and monitor your daily intake.'),
    ],
  });
  const elite = pkg({
    name: 'Elite', subtitle: 'The full coaching ecosystem', icon_key: 'crown', includes_label: 'Everything in Essential & Complete, plus:', emphasis: 'glow',
    features: [
      f('calendar-check', 'Biweekly workout and nutrition check-ins', 'Adherence, guidance, and practical tips.'),
      f('apple', 'Complete nutrition coaching', 'What, when, and how to eat for your goals.'),
      f('cooking-pot', 'Cooking and meal-prep guidance', 'Practical tips to make healthy eating easier and consistent.'),
      f('book-open', 'Healthy recipes, meals, and snacks', 'Breakfast, lunch, dinner, and more.'),
      f('chef-hat', 'Full range of recipes', 'Options for a wide range of dietary preferences and restrictions.'),
      f('play-square', 'Online exercise form reviews', 'Video-based feedback and guidance.'),
      f('layers', 'Ecosystem Intelligence', 'Connects your training, nutrition, recovery, and progress to identify patterns and suggest personalized adjustments.'),
    ],
  });
  const one = { id: newId(), code: '1:1', label: 'Private Coaching', people: 1 };
  const two = { id: newId(), code: '1:2', label: 'Shared Coaching (2 people)', people: 2 };
  const price = (p: PlanPackage, option: { id: string }, perWeek: number, dollars: number) => ({
    package_id: p.id, option_id: option.id, sessions_per_week: perWeek, price_cents: dollars * 100,
  });
  return {
    presentation: {
      brand_name: brandName.slice(0, 60), headline: 'Train · Eat · Progress', subheading: 'Personalized coaching to build a stronger, healthier you',
      footer_title: 'Training options', cta_label: '', contact_text: '', contact_url: null, logo_path: null, use_coach_photo: false,
      accent: 'copper', currency: 'USD',
    },
    packages: [essential, complete, elite],
    options: [one, two],
    prices: [
      price(essential, one, 1, 60), price(essential, one, 2, 60), price(essential, two, 1, 45), price(essential, two, 2, 45),
      price(complete, one, 1, 70), price(complete, one, 2, 70), price(complete, two, 1, 50), price(complete, two, 2, 50),
      price(elite, one, 1, 80), price(elite, one, 2, 75), price(elite, two, 1, 55), price(elite, two, 2, 55),
    ],
  };
}
