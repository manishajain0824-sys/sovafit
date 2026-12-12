import { supabasePublicKey } from '@/lib/supabase/keys';
import { handleVouch } from '@/worker/vouch';
import { vouchConfig } from '@/worker/vouch-config';

// On Cloudflare, worker.ts answers POST /api/vouch itself (without loading Next.js) and this route never runs. It is
// the same handler, kept so the app stays portable: on any other host the coach shell pages still get their vouch.
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  const config = vouchConfig(process.env, { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', supabasePublicKey: supabasePublicKey() });
  return handleVouch(request, config);
}
