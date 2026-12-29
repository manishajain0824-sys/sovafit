import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Card, Logo, Screen } from '@/components/ui';
import { AUTH_TITLE_GAP, authCardStyle, authNoteStyle, authTitleStyle } from '@/components/ui/painter-auth';
import { useTheme } from '@/theme/use-theme';
import { TITLE_MAX_SCALE } from '@/lib/large-text';

/**
 * Branded frame for the signed-out screens: logo, then the form card. No sample stat tiles (product owner,
 * 2026-11-19): made-up numbers ("Streak 12") read as the client's own.
 * Painter G6 (P17): the form card is the screen's one hero card; serif page title; the note is a text2 secondary line.
 * `below`: on the page itself, under the card ("One quick thing"'s Delete account link).
 */
export function AuthShell({ title, note, below, children }: { title: string; note?: string; below?: ReactNode; children: ReactNode }) {
  const { scheme } = useTheme();
  return (
    <Screen centred>
      <Logo size="lg" />
      <Card variant="hero" style={authCardStyle(scheme)}>
        <View style={{ gap: AUTH_TITLE_GAP }}>
          <Text style={authTitleStyle(scheme)} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {title}
          </Text>
          {note ? <Text style={authNoteStyle(scheme)}>{note}</Text> : null}
        </View>
        {children}
      </Card>
      {below}
    </Screen>
  );
}
