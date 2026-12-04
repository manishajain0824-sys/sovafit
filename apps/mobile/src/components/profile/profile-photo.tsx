import { useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Image, Linking, Platform, Pressable, StyleSheet, Text, View, findNodeHandle, type HostInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSignedUrls } from '@/components/community/parts';
import { withVersion } from '@/lib/coach-profile';
import { avatarThumb } from '@/lib/community-media';
import { ProfilePhotoError, removeProfilePhoto, setProfilePhoto, useMyPhoto } from '@/lib/profile-photo';
import { profilePhotoA11y, profilePhotoInitials, profilePhotoSheet, type ProfilePhotoAction } from '@/lib/profile-photo-logic';
import { elevatedFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { SETTINGS_APP } from '@/lib/platform-copy';

/** A link to show my photo: the one just picked, else a signed link to the saved thumbnail; null means initials. */
export function useMyPhotoUrl(userId: string | null): { url: string | null; hasPhoto: boolean } {
  const mine = useMyPhoto(userId);
  const thumb = mine.path ? avatarThumb(mine.path) : null;
  const signed = useSignedUrls('avatars', thumb ? [thumb] : []);
  if (mine.localUri) return { url: mine.localUri, hasPhoto: true };
  const link = thumb ? signed[thumb] : undefined;
  return { url: link ? withVersion(link, mine.version) : null, hasPhoto: mine.path !== null };
}

/** A round photo, or initials on the fill colour; falls back to initials when the image can't load (offline). */
export function PhotoCircle({ url, initials, size, testID }: { url: string | null; initials: string; size: number; testID?: string }) {
  const { text, restyled, lift } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: size, height: size, borderRadius: size / 2 };
  const initialsOnly = !(url && failed !== url);
  return (
    // Light/dark-theme refresh: initials sit in a white circle with a hairline (the sand fill vanished on the page).
    <View style={[styles.circle, box, initialsOnly && restyled && styles.white, initialsOnly && lift('outline')]} testID={testID}>
      {url && failed !== url ? (
        <Image source={{ uri: url }} style={box} onError={() => setFailed(url)} accessible={false} testID={testID ? `${testID}-image` : undefined} />
      ) : (
        <Text style={[text('button'), { fontSize: Math.round(size * 0.34) }]} maxFontSizeMultiplier={1}>
          {initials}
        </Text>
      )}
    </View>
  );
}

const AVATAR = 76;
const BADGE = 27;
const RING = 3;
const BADGE_OUTSET = 5;

const PLUS = 'M12 4v16M4 12h16';

/**
 * The iOS action sheet (bottom of the screen on iPhone, Remove photo in red, Cancel apart), never a centred alert
 * (build 13 review). On iPad it points at the avatar (`anchor`) instead of floating mid-screen.
 */
function ask(hasPhoto: boolean, anchor: number | null | undefined): Promise<ProfilePhotoAction> {
  const sheet = profilePhotoSheet(hasPhoto);
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: sheet.title,
          options: sheet.options,
          cancelButtonIndex: sheet.cancelButtonIndex,
          destructiveButtonIndex: sheet.destructiveButtonIndex,
          anchor: anchor ?? undefined,
        },
        (i) => resolve(sheet.keys[i] ?? 'cancel'),
      );
      return;
    }
    Alert.alert(
      sheet.title,
      undefined,
      sheet.keys.map((key, i) => ({
        text: sheet.options[i],
        style: key === 'remove' ? ('destructive' as const) : key === 'cancel' ? ('cancel' as const) : ('default' as const),
        onPress: () => resolve(key),
      })),
      { cancelable: true, onDismiss: () => resolve('cancel') },
    );
  });
}

function showFailure(e: unknown) {
  if (e instanceof ProfilePhotoError && e.message === 'camera_denied') {
    Alert.alert('Camera is off for Sovafit', `Turn on the camera in ${SETTINGS_APP} to take your profile photo.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ]);
    return;
  }
  Alert.alert('Profile photo', e instanceof ProfilePhotoError ? e.message : 'Something went wrong. Please try again.');
}

/**
 * Profile header photo (AV1, copper badge 1C / 3C): a 76 pt circle with the photo or initials, and a copper "+" badge
 * on the bottom-right edge cut out by a ring in the page colour. The circle and the badge are one button that opens
 * the Profile photo sheet: Take photo, Choose photo, Remove photo (only when set), Cancel.
 */
export function ProfilePhotoButton({ userId, name, email }: { userId: string | null; name: string | null; email: string | null }) {
  const { colors } = useTheme();
  const { url, hasPhoto } = useMyPhotoUrl(userId);
  const [busy, setBusy] = useState(false);
  const a11y = profilePhotoA11y(hasPhoto);
  const avatarRef = useRef<HostInstance>(null);

  const onPress = async () => {
    if (!userId || busy) return;
    const action = await ask(hasPhoto, findNodeHandle(avatarRef.current));
    if (action === 'cancel') return;
    setBusy(true);
    try {
      if (action === 'remove') await removeProfilePhoto(userId);
      else await setProfilePhoto(userId, action);
    } catch (e) {
      showFailure(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      ref={avatarRef}
      testID="profile-avatar"
      onPress={() => void onPress()}
      accessibilityRole="button"
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
      accessibilityState={{ busy }}
      hitSlop={BADGE_OUTSET}
      style={({ pressed }) => [styles.control, (pressed || busy) && { opacity: pressedOpacity }]}
    >
      <PhotoCircle url={url} initials={profilePhotoInitials(name, email)} size={AVATAR} testID="profile-avatar-photo" />
      <View style={styles.badgeRing} testID="profile-avatar-badge" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.badge}>
          <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.onBrand} strokeWidth={4} strokeLinecap="round">
            <Path d={PLUS} />
          </Svg>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  white: { backgroundColor: elevatedFill },
  circle: { alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill, overflow: 'hidden' },
  control: { width: AVATAR, height: AVATAR },
  badgeRing: {
    position: 'absolute',
    right: -BADGE_OUTSET,
    bottom: -BADGE_OUTSET,
    width: BADGE + 2 * RING,
    height: BADGE + 2 * RING,
    borderRadius: (BADGE + 2 * RING) / 2,
    padding: RING,
    backgroundColor: palette.bg,
  },
  badge: { width: BADGE, height: BADGE, borderRadius: BADGE / 2, backgroundColor: palette.brand, alignItems: 'center', justifyContent: 'center' },
});
