import { Linking, StyleSheet, Text, View } from 'react-native';
import { borderWidth } from '@caltracker/design-tokens';
import { Button } from '@/components/ui';
import { SETTINGS_APP } from '@/lib/platform-copy';
import { usePush } from '@/lib/use-push';
import { palette, tintCaption } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * "Notifications are off" notice, shared by Settings -> Notifications and the activity inbox. Shown only once iOS has
 * answered and the answer is not "allowed". Never asked yet: the button asks iOS. Turned off: it opens iPhone Settings.
 */
export function NotificationsOffBanner({
  testID = 'notifications-off-banner',
  buttonTestID = 'notifications-open-settings',
  heading = 'Notifications are off · choices paused',
  caption,
}: {
  testID?: string;
  buttonTestID?: string;
  heading?: string;
  caption?: string;
}) {
  const { text, space, radius } = useTheme();
  const { permission, requestPermission } = usePush();
  if (permission === null || permission === 'granted') return null;
  return (
    <View testID={testID} style={[styles.banner, { borderRadius: radius.button, padding: space[4], gap: space[2] }]}>
      <Text style={text('sectionHeading')}>{heading}</Text>
      {caption ? <Text style={[text('caption'), { color: tintCaption }]}>{caption}</Text> : null}
      <View style={styles.start}>
        <Button
          variant="secondary"
          testID={buttonTestID}
          title={permission === 'undetermined' ? 'Turn on notifications' : `Open ${SETTINGS_APP}`}
          onPress={() => {
            if (permission === 'undetermined') void requestPermission();
            else void Linking.openSettings();
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  banner: { backgroundColor: palette.celebrateBg, borderWidth: borderWidth.card, borderColor: palette.line },
});
