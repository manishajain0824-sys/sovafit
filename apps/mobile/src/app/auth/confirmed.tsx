import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Button, Card, ErrorText, Logo, Screen } from '@/components/ui';
import { authPlainCardStyle, authSpinnerColor } from '@/components/ui/painter-auth';
import { LINK_FAILED, codeFromLink, completeConfirmation, oncePerCode } from '@/lib/confirm-link';
import { pkceVerifier, supabase } from '@/lib/supabase';
import { useTheme } from '@/theme/use-theme';
import type { ShownError } from '@/lib/error-shown';

// Module level, so it also survives the screen remounting: each code is exchanged once, and a re-run of the
// effect below (a new router or linking URL) waits for that same exchange instead of starting a second one.
const confirmCode = oncePerCode((code: string) => completeConfirmation(supabase, code, { verifier: pkceVerifier }));

// Opened by caltracker://auth/confirmed?code=... from the confirmation email (PKCE flow).
// A successful exchange fires the session listener, which runs claimWorkspace() and enters the app.
export default function Confirmed() {
  const router = useRouter();
  // The route param is set on warm and cold opens; the linking URL is a fallback. Query string only (PKCE).
  const params = useLocalSearchParams<{ code?: string }>();
  const url = Linking.useLinkingURL();
  const code = codeFromLink(params.code, url);
  const [error, setError] = useState<ShownError | null>(null);
  const { scheme } = useTheme();

  useEffect(() => {
    let cancelled = false;
    if (!code) {
      // No code arrived (e.g. the screen was opened directly): never leave the spinner hanging.
      const t = setTimeout(() => setError({ code: 'link_failed', text: LINK_FAILED }), 4000);
      return () => clearTimeout(t);
    }
    void confirmCode(code).then((result) => {
      if (cancelled) return;
      if (result.ok) router.replace('/');
      else setError({ code: 'link_failed', text: result.message });
    });
    return () => {
      cancelled = true;
    };
  }, [code, router]);

  return (
    <Screen centred>
      <Logo size="lg" />
      {error ? (
        // Painter G6 m12: the failure sits in a card. L1, not hero: the error is its first row, and error red on the hero's
        // corner glow is under 4.5 : 1 in Dark (painter-auth.test.ts).
        <Card variant="l1" style={authPlainCardStyle(scheme)}>
          <ErrorText code={error.code}>{error.text}</ErrorText>
          <Button testID="go-sign-in" title="Go to sign in" onPress={() => router.replace('/sign-in')} />
        </Card>
      ) : (
        <ActivityIndicator size="large" color={authSpinnerColor(scheme)} accessibilityLabel="Confirming your email" />
      )}
    </Screen>
  );
}
