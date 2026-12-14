/**
 * Progress photos are held until a native build (owner decision, 14 Dec 2026): no OTA built from main may reach any
 * photos UI. Every entry point (the Progress card, the progress-detail/photos route and its deep link) checks this.
 * Flipped to true in the follow-up native-build PR. JS only; no env.
 */
export const PROGRESS_PHOTOS_ENABLED = false;
