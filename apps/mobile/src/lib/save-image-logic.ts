// The steps behind "Save image", kept free of native modules so they can be tested. save-image.ts plugs in the real
// photo library and view capture.

export type SaveImageResult = 'saved' | 'denied' | 'failed';

/** Every saved sticker card is this size (4:5, the Instagram portrait size), whatever the phone. */
export const SAVED_CARD_PX = { width: 1080, height: 1350 } as const;

/** The year recap's pictures: a whole story frame (9:16), ready to post as a story. */
export const SAVED_STORY_PX = { width: 1080, height: 1920 } as const;

/**
 * The width and height to give react-native-view-shot for a SAVED_CARD_PX picture. Its iOS side reads them as points
 * and draws at the screen's scale (1080 "wide" saved 3240 px on a 3x phone), its Android side as pixels.
 */
export function captureSize(os: string, pixelRatio: number, px: { width: number; height: number } = SAVED_CARD_PX): { width: number; height: number } {
  if (os !== 'ios') return { width: px.width, height: px.height };
  return { width: px.width / pixelRatio, height: px.height / pixelRatio };
}

/**
 * 'card': a sticker card, pinned to SAVED_CARD_PX. 'story': a year recap stage, pinned to SAVED_STORY_PX. 'own': a
 * picture as tall as what is on it (the summary).
 */
export type SavedSize = 'card' | 'story' | 'own';

/**
 * The options for react-native-view-shot. 'own' gives no width or height, so the file is the view's size at the screen's
 * scale, with either renderer.
 */
export function captureOptions(size: SavedSize, fallback: boolean, os: string, pixelRatio: number) {
  return {
    format: 'png' as const,
    quality: 1,
    result: 'tmpfile' as const,
    useRenderInContext: fallback,
    ...(size === 'card' ? captureSize(os, pixelRatio) : size === 'story' ? captureSize(os, pixelRatio, SAVED_STORY_PX) : {}),
  };
}

/** What the button says back: a toast when it worked, an alert (with a way to Settings when needed) when not. iOS. */
export const SAVE_MESSAGES: Record<SaveImageResult, string> = {
  saved: 'Saved to Photos',
  denied: 'Sovafit isn’t allowed to add photos. Turn on “Add Photos Only” for Sovafit in Settings to save cards.',
  failed: 'Couldn’t save the image. Try again.',
};

/** Android has no Photos app or "Add Photos Only" switch: the same messages in its words. */
const ANDROID_SAVE_MESSAGES: Record<SaveImageResult, string> = {
  saved: 'Saved to Gallery',
  denied: 'Sovafit isn’t allowed to save photos. Allow Photos and videos for Sovafit in Settings to save cards.',
  failed: SAVE_MESSAGES.failed,
};

/** The messages for a platform (Platform.OS): iOS keeps its exact wording. */
export function saveMessages(os: string): Record<SaveImageResult, string> {
  return os === 'android' ? ANDROID_SAVE_MESSAGES : SAVE_MESSAGES;
}

/** The title of the "not allowed" alert for a platform. */
export function saveDeniedTitle(os: string): string {
  return os === 'android' ? 'Allow saving photos' : 'Allow saving to Photos';
}

export type SaveImageDeps = {
  /** Asks (once) for add-only access to the photo library; true when granted. */
  requestAddPermission: () => Promise<boolean>;
  /** Draws the card to a temporary PNG and gives back its file URI. `fallback` uses the slower, safer renderer. */
  capture: (fallback: boolean) => Promise<string>;
  /** Adds the file to the photo library. */
  addToLibrary: (uri: string) => Promise<void>;
  /** Told about every failure, so it is never silent in development. */
  report?: (step: 'permission' | 'capture' | 'save', error: unknown) => void;
};

/**
 * Permission first (a "no" means Settings, not "try again"), then the picture, then the library. On iOS, drawing a
 * view that sits off screen can fail with the normal renderer, so a failed capture is retried once with the other one.
 */
export async function saveCard(deps: SaveImageDeps): Promise<SaveImageResult> {
  try {
    if (!(await deps.requestAddPermission())) return 'denied';
  } catch (e) {
    deps.report?.('permission', e);
    return 'failed';
  }
  let uri: string;
  try {
    uri = await deps.capture(false);
  } catch (first) {
    deps.report?.('capture', first);
    try {
      uri = await deps.capture(true);
    } catch (second) {
      deps.report?.('capture', second);
      return 'failed';
    }
  }
  try {
    await deps.addToLibrary(uri);
    return 'saved';
  } catch (e) {
    deps.report?.('save', e);
    return 'failed';
  }
}
