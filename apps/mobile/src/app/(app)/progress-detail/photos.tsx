import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { formatPlainDayMonthYear, localToday } from '@caltracker/shared';
import { PhotoConsentSheet } from '@/components/progress/photo-consent-sheet';
import { SectionHeader } from '@/components/progress/parts';
import { Button, Screen } from '@/components/ui';
import { Modal } from '@/components/ui/app-modal';
import { MenuSheet, type MenuSheetItem } from '@/components/ui/menu-sheet';
import { CloseButton } from '@/components/ui/nav-buttons';
import { clearPhotoCaches } from '@/lib/clear-photo-cache';
import { compressProgressPhoto, PhotoError } from '@/lib/compress-photo';
import { clearPhotoFiles } from '@/lib/progress-photos-local';
import {
  addProgressPhoto,
  deleteProgressPhoto,
  fetchProgressPhotos,
  progressPhotoLinks,
  sweepStrayPhotoFiles,
  turnOffProgressPhotos,
  turnOnProgressPhotos,
} from '@/lib/progress-photos-api';
import {
  ANGLES,
  ANGLE_LABEL,
  CONSENT_COPY,
  PHOTO_ERROR_COPY,
  afterRemoveMessage,
  canAddPhotos,
  canTurnOff,
  daysWithToday,
  photosMode,
  toPhotoError,
  type Angle,
  type PhotosState,
  type ProgressPhoto,
} from '@/lib/progress-photos-logic';
import { PROGRESS_PHOTOS_ENABLED } from '@/lib/progress-photos-flag';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

type Load = PhotosState & { photos: ProgressPhoto[] };

/**
 * Progress photos (PR2; database in 20261214400000_progress_photos.sql). Opt-in first (the consent sheet); then today's
 * front / side / back slots and the older check-ins by date. Photos show through short-lived signed links only. Nothing
 * is queued: with no signal a photo is not saved and the screen says so. Delete one from its full view; "Turn off" (⋯)
 * deletes them all. After either, the files are removed from Storage (left-overs are swept when the screen opens).
 */
export default function ProgressPhotosGate() {
  if (!PROGRESS_PHOTOS_ENABLED) return <Redirect href="/progress" />;
  return <ProgressPhotosScreen />;
}

function ProgressPhotosScreen() {
  const { text, space, radius, colors } = useTheme();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [load, setLoad] = useState<Load>({ status: 'loading', consented: null, photos: [] });
  const [links, setLinks] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [picking, setPicking] = useState<Angle | null>(null);
  const [saving, setSaving] = useState<Angle | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewing, setViewing] = useState<ProgressPhoto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const swept = useRef(false);
  const loaded = useRef(false);
  const today = localToday();

  const read = useCallback(async (afterAction = false) => {
    if (!workspaceId || !userId) return;
    try {
      const r = await fetchProgressPhotos(workspaceId, userId);
      loaded.current = true;
      setMessage((m) => (m === PHOTO_ERROR_COPY.failed ? null : m));
      setLoad({ status: 'ready', consented: r.consented, photos: r.photos });
      setLinks(await progressPhotoLinks(r.photos.map((p) => p.thumbPath)));
      if (!swept.current) {
        swept.current = true;
        void sweepStrayPhotoFiles(workspaceId, userId, r.photos);
      }
    } catch (e) {
      const err = toPhotoError(e);
      setLoad((l) => ({ ...l, status: err.code === 'offline' ? 'offline' : 'error' }));
      // A refresh that timed out over photos already shown: keep the list and say so (the Offline pill is only for no signal).
      // After an add or delete that worked, a slow reload says nothing new: the action itself succeeded.
      if (loaded.current && !afterAction && err.code !== 'offline') setMessage(PHOTO_ERROR_COPY.failed);
    }
  }, [workspaceId, userId]);

  useEffect(() => {
    void read();
  }, [read]);

  const onRefresh = () => {
    setRefreshing(true);
    void read().finally(() => setRefreshing(false));
  };

  const mode = photosMode(load);

  const agree = async () => {
    if (!workspaceId) return;
    setConsentBusy(true);
    setConsentError(null);
    try {
      await turnOnProgressPhotos(workspaceId);
      setConsentOpen(false);
      await read(true);
    } catch (e) {
      setConsentError(toPhotoError(e).message);
    } finally {
      setConsentBusy(false);
    }
  };

  const take = async (angle: Angle, source: 'camera' | 'library') => {
    if (!workspaceId || !userId || !canAddPhotos(load)) return;
    setMessage(null);
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return setMessage('Allow camera access for Sovafit in Settings to take a photo.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
      const res = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) return;
      setSaving(angle);
      let photo: Awaited<ReturnType<typeof compressProgressPhoto>> | undefined;
      try {
        photo = await compressProgressPhoto({ uri: asset.uri, width: asset.width, height: asset.height });
        await addProgressPhoto(workspaceId, userId, photo, angle, today);
      } finally {
        // Nothing is queued: this photo's own cache files (original, photo, thumbnail) go whether it saved or not.
        clearPhotoFiles([asset.uri, photo?.fullUri, photo?.thumbUri]);
      }
      await read(true);
    } catch (e) {
      setMessage(e instanceof PhotoError ? e.message : toPhotoError(e).message);
    } finally {
      setSaving(null);
    }
  };

  const confirmDelete = (p: ProgressPhoto) => {
    Alert.alert(`Delete this ${ANGLE_LABEL[p.angle].toLowerCase()} photo?`, 'It is deleted for you and your coach. This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete photo',
        style: 'destructive',
        onPress: () => {
          setViewing(null);
          void deleteProgressPhoto(p.id)
            .then(async (r) => {
              await clearPhotoCaches();
              setMessage(afterRemoveMessage('photo', r.filesRemoved));
              return read(true);
            })
            .catch((e: unknown) => setMessage(toPhotoError(e).message));
        },
      },
    ]);
  };

  const confirmTurnOff = () => {
    Alert.alert('Turn off progress photos?', 'All your progress photos are deleted, for you and your coach. Progress photos turn off and nothing is shared with your coach. This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Turn off and delete all',
        style: 'destructive',
        onPress: () => {
          if (!workspaceId) return;
          void turnOffProgressPhotos(workspaceId)
            .then(async (r) => {
              await clearPhotoCaches();
              setMessage(afterRemoveMessage('all', r.filesRemoved));
              return read(true);
            })
            .catch((e: unknown) => setMessage(toPhotoError(e).message));
        },
      },
    ]);
  };

  const sourceItems: MenuSheetItem[] = picking
    ? [
        { label: 'Take photo', icon: 'camera', testID: 'photos-take', onPress: () => void take(picking, 'camera') },
        { label: 'Choose from library', icon: 'image', testID: 'photos-choose', onPress: () => void take(picking, 'library') },
      ]
    : [];

  const days = daysWithToday(load.photos, today);
  const tile = { borderRadius: radius.input, aspectRatio: 3 / 4 } as const;

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <View style={{ gap: space[3.5] }}>
        <SectionHeader
          title="Progress photos"
          backTestID="photos-back"
          offline={load.status === 'offline' && load.consented !== null}
          right={
            workspaceId && canTurnOff(load) ? (
              <Pressable
                testID="photos-more"
                accessibilityRole="button"
                accessibilityLabel="More options"
                onPress={() => setMenuOpen(true)}
                style={({ pressed }) => [styles.more, pressed && { opacity: pressedOpacity }]}
              >
                <Text style={[text('sectionHeading'), styles.moreText]}>···</Text>
              </Pressable>
            ) : undefined
          }
        />

        {message ? (
          <Text style={[text('body'), styles.error]} accessibilityLiveRegion="polite" testID="photos-message">
            {message}
          </Text>
        ) : null}

        {!workspaceId ? (
          <Text style={[text('body'), styles.muted]} testID="photos-no-coach">
            Progress photos are shared with your coach. Join a coach to use them.
          </Text>
        ) : mode === 'loading' ? (
          <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" />
        ) : mode === 'error' ? (
          <View style={{ gap: space[2] }} testID="photos-load-error">
            <Text style={[text('body'), styles.error]}>
              {load.status === 'offline' ? 'You’re offline. Progress photos need signal.' : PHOTO_ERROR_COPY.failed}
            </Text>
            <Button variant="secondary" title="Try again" onPress={onRefresh} busy={refreshing} />
          </View>
        ) : mode === 'consent' ? (
          <View testID="photos-intro" style={[styles.card, { borderRadius: radius.card, padding: space[4], gap: space[3], borderColor: colors.copperText }]}>
            <Text style={[text('sectionHeading'), { color: colors.copperText }]}>See how far you’ve come</Text>
            <Text style={[text('body'), styles.muted]}>{CONSENT_COPY.lines[0]}</Text>
            <Text style={[text('body'), styles.muted]}>{CONSENT_COPY.lines[1]}</Text>
            <Button
              testID="photos-get-started"
              title="Get started"
              onPress={() => {
                setConsentError(null);
                setConsentOpen(true);
              }}
            />
          </View>
        ) : (
          <>
            {load.photos.length === 0 ? (
              <Text style={[text('body'), styles.muted]} testID="photos-empty">
                No photos yet. Take a front, side and back photo today, then again every few weeks in the same spot and light.
              </Text>
            ) : null}
            {days.map((d) => (
              <View key={d.day} testID={`photos-day-${d.day}`} style={[styles.card, { borderRadius: radius.card, padding: space[3], gap: space[2.5], borderColor: palette.divider }]}>
                <Text style={[text('caption'), styles.overline, d.day === today && { color: colors.copperText }]}>
                  {d.day === today ? 'Today' : formatPlainDayMonthYear(d.day)}
                </Text>
                <View style={[styles.row, { gap: space[2] }]}>
                  {ANGLES.map((angle) => {
                    const p = d.photos[angle];
                    const url = p ? links[p.thumbPath] : undefined;
                    const canAdd = !p && d.day === today;
                    if (!p && !canAdd) {
                      return (
                        <View key={angle} style={[styles.slot, tile, styles.slotEmpty]} accessible accessibilityLabel={`${ANGLE_LABEL[angle]}: no photo`}>
                          <Text style={[text('caption'), styles.muted]}>{ANGLE_LABEL[angle]}</Text>
                        </View>
                      );
                    }
                    return (
                      <Pressable
                        key={angle}
                        testID={`photos-slot-${d.day}-${angle}`}
                        accessibilityRole="button"
                        accessibilityLabel={p ? `${ANGLE_LABEL[angle]} photo` : `Add ${ANGLE_LABEL[angle].toLowerCase()} photo`}
                        disabled={saving !== null}
                        onPress={() => (p ? setViewing(p) : setPicking(angle))}
                        style={({ pressed }) => [styles.slot, tile, p ? styles.slotPhoto : [styles.slotAdd, { borderColor: colors.copperText }], pressed && { opacity: pressedOpacity }]}
                      >
                        {p && url ? <Image source={{ uri: url }} cachePolicy="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.input }]} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
                        {saving === angle && d.day === today ? (
                          <ActivityIndicator color={palette.ink} accessibilityLabel="Saving" />
                        ) : !p ? (
                          <Text style={[text('sectionHeading'), { color: colors.copperText }]}>{`+ ${ANGLE_LABEL[angle]}`}</Text>
                        ) : (
                          <Text style={[text('caption'), styles.label, { borderRadius: radius.pill }]}>{ANGLE_LABEL[angle]}</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
            <Text style={[text('caption'), styles.muted]}>Only you and your coach can see these photos.</Text>
          </>
        )}
      </View>

      <PhotoConsentSheet visible={consentOpen} busy={consentBusy} error={consentError} onAgree={() => void agree()} onClose={() => setConsentOpen(false)} />

      <MenuSheet title={picking ? `${ANGLE_LABEL[picking]} photo` : null} items={sourceItems} onClose={() => setPicking(null)} cancelTestID="photos-source-cancel" />

      <MenuSheet
        title={menuOpen ? '' : null}
        items={[{ label: 'Turn off and delete all photos', icon: 'bin', testID: 'photos-turn-off', destructive: true, onPress: confirmTurnOff }]}
        onClose={() => setMenuOpen(false)}
        cancelTestID="photos-menu-cancel"
      />

      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} onDelete={confirmDelete} />
    </Screen>
  );
}

/** One photo full size (a fresh short-lived link), with Delete. */
function PhotoViewer({ photo, onClose, onDelete }: { photo: ProgressPhoto | null; onClose: () => void; onDelete: (p: ProgressPhoto) => void }) {
  const { text, space } = useTheme();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!photo) return;
    let live = true;
    void progressPhotoLinks([photo.photoPath]).then((l) => live && setUrl(l[photo.photoPath] ?? null));
    return () => {
      live = false;
    };
  }, [photo]);
  return (
    <Modal visible={photo !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.viewer} edges={['top', 'bottom']}>
        <View style={[styles.row, { padding: space[4], gap: space[2] }]}>
          <Text style={[text('sectionHeading'), styles.flex]} accessibilityRole="header">
            {photo ? `${ANGLE_LABEL[photo.angle]} · ${formatPlainDayMonthYear(photo.takenOn)}` : ''}
          </Text>
          <CloseButton testID="photo-viewer-close" onPress={onClose} />
        </View>
        <View style={[styles.flex, styles.centre]}>
          {url ? (
            <Image source={{ uri: url }} cachePolicy="none" style={styles.full} contentFit="contain" accessibilityIgnoresInvertColors accessibilityLabel="Progress photo" />
          ) : (
            <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" />
          )}
        </View>
        <View style={{ padding: space[4] }}>
          <Button testID="photo-viewer-delete" variant="secondary" title="Delete photo" onPress={() => photo && onDelete(photo)} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  centre: { alignItems: 'center', justifyContent: 'center' },
  muted: { color: palette.text2 },
  error: { color: palette.error },
  card: { backgroundColor: palette.card, borderWidth: 1 },
  overline: { textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2 },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  slotEmpty: { backgroundColor: palette.fill },
  slotAdd: { borderWidth: 1.5, borderStyle: 'dashed', backgroundColor: palette.fill },
  slotPhoto: { backgroundColor: palette.fill, justifyContent: 'flex-end', paddingBottom: 6 },
  label: { backgroundColor: palette.card, color: palette.text, paddingHorizontal: 8, overflow: 'hidden' },
  more: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: palette.text },
  viewer: { flex: 1, backgroundColor: palette.bg },
  full: { width: '100%', height: '100%' },
});
