import { SignOutForm } from '@/components/sign-out/sign-out-form';
import { AuthShell, Button } from '@/components/ui';
import { sessionClaims } from '@/lib/coach-security/server';
import { createServerSupabase } from '@/lib/supabase/server';

export default async function NotACoachPage() {
  const { data } = await (await createServerSupabase()).auth.getClaims();
  const claims = data?.claims ? sessionClaims(data.claims) : null;
  return (
    <AuthShell title="This dashboard is for coaches. Clients use the Sovafit app.">
      <SignOutForm userId={claims?.userId ?? ''}>
        <Button type="submit" variant="secondary">Sign out</Button>
      </SignOutForm>
    </AuthShell>
  );
}
