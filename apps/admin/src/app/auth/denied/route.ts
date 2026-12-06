import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';

/**
 * Not an admin at all: sign out this browser, then the sign-in page. POST only (the "Not authorised" page's button), so
 * another site can't sign an admin out with an image or a link (logout CSRF). A low role stays signed in.
 */
export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: 'local' });
  return NextResponse.redirect(new URL('/sign-in', request.url), 303);
}
