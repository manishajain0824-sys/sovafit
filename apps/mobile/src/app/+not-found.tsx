import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ladderText } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';

/**
 * Any link the app doesn't know (an old notification, a mistyped deep link). "Back to home" goes to "/", which opens
 * Today for a signed-in client (or sign-in when signed out), so it never lands on another dead end.
 * Painter look: one L1 card on the page colour, the type ladder, the kit's primary button.
 */
export default function NotFoundScreen() {
  const router = useRouter();
  const { space, scheme, colors } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: space[6] }}>
        <Card variant="l1" testID="not-found-card" style={{ alignItems: 'center', gap: space[4] }}>
          <Text style={[ladderText('pageTitle', scheme), { textAlign: 'center' }]} accessibilityRole="header" testID="not-found-title">
            This page isn&apos;t available
          </Text>
          <Text style={[ladderText('secondary', scheme), { textAlign: 'center', fontSize: 15, lineHeight: 22 }]}>The link may be old, or the page has moved.</Text>
          <Button testID="not-found-home" title="Back to home" onPress={() => router.replace('/')} />
        </Card>
      </View>
    </SafeAreaView>
  );
}
