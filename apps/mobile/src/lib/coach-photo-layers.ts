// Which layers a picture slot shows (the coach's own picture over the library's), as plain functions so every state
// is unit tested without React. The library picture shows until the coach's has loaded; a coach link that failed is
// dropped (and tried again only at a NEW link); the slot is never blank: library picture, else the placeholder.

export type Slot = {
  /** The coach picture's current signed link, if it has one. */
  coachUri?: string;
  libraryUri?: string;
  /** The coach picture is on screen (it loaded, and no link of it has failed since). */
  loaded: boolean;
  /** The coach link that failed, so a renewed (different) link is tried again. */
  failedUri: string | null;
  libraryFailed: boolean;
};

export const initialSlot: Slot = { loaded: false, failedUri: null, libraryFailed: false };

export type Layers = { showLibrary: boolean; showPlaceholder: boolean; mountCoach: boolean; coachVisible: boolean };

export function slotLayers(s: Slot): Layers {
  const mountCoach = s.coachUri !== undefined && s.coachUri !== s.failedUri;
  const coachVisible = mountCoach && s.loaded;
  const showLibrary = !!s.libraryUri && !s.libraryFailed && !coachVisible;
  return { showLibrary, showPlaceholder: !showLibrary && !coachVisible, mountCoach, coachVisible };
}

export const onCoachLoad = (s: Slot): Slot => ({ ...s, loaded: true });
/** A link failed: it is dropped, and nothing counts as loaded until a link loads again. */
export const onCoachError = (s: Slot, uri: string): Slot => ({ ...s, failedUri: uri, loaded: false });
export const onLibraryError = (s: Slot): Slot => ({ ...s, libraryFailed: true });

/** The details sheet shows the coach's pictures only as a pair: there is one, and no link of it has failed. */
export function coachPairOk(uris: readonly (string | undefined)[], failed: readonly string[]): boolean {
  return uris.length > 0 && uris.every((u) => u !== undefined && !failed.includes(u));
}
