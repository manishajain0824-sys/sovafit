import { Redirect } from 'expo-router';

/** The coach's meals are in the one recipe list now (Recipes > From your coach); old links land there. */
export default function CoachMealsScreen() {
  return <Redirect href="/recipes" />;
}
