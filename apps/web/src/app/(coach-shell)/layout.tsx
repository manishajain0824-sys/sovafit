import { COACH_VIEWPORT } from '@/lib/theme';
import { ShellLayout } from './shell-layout';

// Coach pages served as prebuilt shells (src/lib/static-pages.ts SHELL_PAGES): built once, the same for everyone, and
// served by worker.ts without loading Next.js (Workers free plan, 10 ms of CPU per request). Nothing here may read the
// session or the request on the server (no cookies(), no createServerSupabase, no server actions: a unit test checks):
// the browser checks the session (lib/coach-gate) and reads the data with the coach's own token, guarded by RLS.
export const dynamic = 'force-static';
// As every coach page (lib/theme.ts COACH_VIEWPORT); the prebuilt copies worker.ts serves carry it too.
export const viewport = COACH_VIEWPORT;

export default function CoachShellLayout({ children }: { children: React.ReactNode }) {
  return <ShellLayout>{children}</ShellLayout>;
}
