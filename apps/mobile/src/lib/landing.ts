/**
 * Where the app opens for a user: sign in, the "Ask your coach" screen, or Today.
 *
 * Used by "/". The signed-in area's guards name the same screens themselves (app/(app)/_layout.tsx).
 */
export function landingHref({ signedIn, hasCoach }: { signedIn: boolean; hasCoach: boolean }): '/sign-in' | '/home' | '/today' {
  if (!signedIn) return '/sign-in';
  return hasCoach ? '/today' : '/home';
}
