// Guards Sign out / Delete account (device-cache-keys.ts): every saved key must be under the app prefix (so it is
// forgotten by default) or a named phone-wide setting. This reads the source, so a new key or a new place that
// writes to storage fails here until it is listed below and checked.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEVICE_SETTING_KEYS } from './device-cache-keys';

const SRC = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__snapshots__' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Source without comments, so key names in prose don't count. */
const code = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/([^:])\/\/.*$/gm, '$1');

const files = sourceFiles(SRC).map((path) => ({ path: relative(SRC, path), text: code(path) }));

/**
 * Every `caltracker.…` name the source spells (up to its first `${`). Each is forgotten on Sign out by the prefix
 * rule unless it is a DEVICE_SETTING_KEYS entry. Add a new one here once you've decided which it is.
 */
const KNOWN_NAMES = new Set([
  'caltracker.',
  // The year the Happy New Year greeting last played: a phone-wide setting (once a year per phone).
  'caltracker.newYearGreeted',
  // The year recap (lib/year-recap-api.ts): its copy, the year it was offered, next year's goal and the mute choice.
  // All per account under the app prefix, so Sign out forgets them.
  'caltracker.yearRecap.',
  'caltracker.yearRecapOffered.',
  'caltracker.yearGoal.',
  'caltracker.yearRecapMuted.',
  'caltracker.yearRecapShared.',
  // Billing step 4: the last my_access answer per account (forgotten on Sign out, like every account key).
  'caltracker.access.',
  // Join consent: a yes to the terms and health data not sent yet, per account (forgotten on Sign out; asked again).
  'caltracker.agreement.',
  'caltracker.today.',
  // The coach's exercise picture PATHS per user and workspace (never signed links); forgotten on Sign out.
  'caltracker.coachPictures.',
  'caltracker.album.',
  'caltracker.ladderAwards.',
  'caltracker.pendingReveals.',
  'caltracker.progress.',
  'caltracker.strength.',
  'caltracker.coach.',
  'caltracker.coachRevealed.',
  'caltracker.exerciseDetail.',
  'caltracker.exerciseIndex.v1',
  'caltracker.exerciseIndexUser.v1',
  // The user who last filled the image cache; forgotten on Sign out with every other account key.
  'caltracker.photoCacheUser',
  'caltracker.food.',
  'caltracker.foodQueue.',
  // First amounts of the logged meals, for no signal (per account and coach, forgotten on Sign out).
  'caltracker.mealSizes.',
  'caltracker.formQueue.',
  'caltracker.forms.',
  'caltracker.form.',
  'caltracker.lockCard.',
  // Android: "✓ Log set" presses waiting for the app (workout-notification.ts); forgotten on Sign out.
  'caltracker.lockCard.androidTicks',
  'caltracker.shareUsage.',
  // Error reports sent today on this install (the daily cap; forgotten on Sign out, which only resets the count).
  'caltracker.errorReports.day',
  'caltracker.todayLogs.',
  'caltracker.todayDetail.',
  'caltracker.activeLog.',
  // AMRAP plan PR 4: the offline AMRAP score list (per account, forgotten on Sign out).
  'caltracker.amrapScores.',
  // AMRAP plan PR 6: the workout_level already told to the server (per account, forgotten on Sign out, then sent again).
  'caltracker.workoutLevel.',
  'caltracker.messageOutbox.',
  'caltracker.pushCardSnoozedUntil.',
  'caltracker.pushCardDismissals.',
  // Age gate (8 Dec 2026): Today's "Add your date of birth" card was put away (per account, forgotten on Sign out).
  'caltracker.dobCardDismissed.',
  // Sova: the coach's assistant reaches them (last answer), and its one-time notice was shown (both forgotten on Sign out).
  'caltracker.assistantReach.',
  'caltracker.assistantNotice.',
  // A1: Today's gentle nudges put away with x (per account, forgotten on Sign out).
  'caltracker.nudgesDismissed.',
  'caltracker.metricGroupsCollapsed.',
  'caltracker.conversation.',
  'caltracker.foodRegionAsked.',
  'caltracker.units.',
  'caltracker.distanceUnit.',
  'caltracker.notificationPrefs.',
  'caltracker.community.reported.',
  'caltracker.progressHub.',
  // N2 PR7: my starred recipes and when I last looked at the recipes list (per account, forgotten on Sign out).
  'caltracker.recipeFavs.',
  'caltracker.recipesSeen.',
  'caltracker.recipeCount.',
  // Logger v2's preview switch (dev / staging builds only): forgotten on Sign out, then back at the default (off).
  'caltracker.loggerV2Preview',
  // Logger v2: each signed-in user's internal-account answer (forgotten on Sign out; asked again next sign-in).
  'caltracker.loggerV2Internal.',
  // Phone-wide settings (kept).
  'caltracker.appearance',
  'caltracker.newStickers',
  'caltracker.stickerSet2',
  'caltracker.communityRecipes',
  // Android's theme at start (theme/android-start.ts): in SecureStore, which Sign out doesn't sweep. Phone-wide like
  // the Appearance; the dark refresh answer is asked again for the next account (it applies from the next start).
  'caltracker.android.appearance',
  'caltracker.android.darkRefresh',
  'caltracker.android.reopenSettings',
  // Notification identifiers, not storage keys.
  'caltracker.rest-end',
  'caltracker.reminder',
  'caltracker.set-timer',
  'caltracker.amrap-end',
  'caltracker.workout',
]);

/**
 * Every file that writes to a key-value store. A new writer must save under the `caltracker.` prefix (or be the
 * encrypted session store, whose keys supabase signOut removes). Add it here once you've checked that.
 */
const KNOWN_WRITERS = new Set([
  'components/new-year-greeting.tsx',
  'lib/year-recap-api.ts',
  'lib/meal-sizes.ts',
  'lib/logger-v2-flag.ts',
  'lib/use-access.ts',
  'lib/join-consent.ts', // caltracker.agreement.<user>
  'components/today/push-card.tsx',
  'components/today/nudge-cards.tsx', // caltracker.nudgesDismissed.<user>
  'components/metrics/metrics-screen-v2.tsx', // caltracker.metricGroupsCollapsed.<user>
  'lib/assistant-choice.ts', // caltracker.assistantReach.<user> / .assistantNotice.<user>
  'lib/birth-date-api.ts', // caltracker.dobCardDismissed.<user> (age gate)
  'theme/appearance.ts',
  'theme/android-start.ts', // caltracker.android.* in SecureStore (Android's theme at start)
  'lib/form-queue.ts',
  'lib/outbox.ts',
  'lib/progress-hub-api.ts',
  'lib/workout-swap-api.ts',
  'lib/added-workouts-api.ts', // caltracker.today.addedWorkouts / .addedSources / .addedStarted.<user>
  'lib/use-forms.tsx',
  'lib/history-api.ts',
  'lib/log-api.ts',
  'lib/metrics-api.ts',
  'lib/coach-reveal.ts',
  'lib/notification-prefs.ts',
  'lib/awards.ts',
  'lib/awards-logic.ts',
  'lib/exercise-index.ts',
  'lib/photo-cache-owner.ts',
  'lib/exercise-detail.ts',
  'lib/apple-health-sync.ts',
  'lib/food-queue.ts',
  'lib/body-api.ts',
  'lib/use-community.tsx',
  'lib/lock-card-pref.ts',
  'lib/workout-notification.ts',
  'lib/usage-sharing-logic.ts',
  'lib/usage-sharing.ts',
  'lib/error-reporting.ts',
  'lib/coach-profile.ts',
  'lib/food-api.ts',
  'lib/recipe-local.ts', // caltracker.recipeFavs.<user>, caltracker.recipesSeen.<user> (N2 PR7), caltracker.recipeCount.<user>.<workspace>
  // N3 weekly plan copy: caltracker.food.<userId>.weekplan.<workspaceId> (forgotten on Sign out with the food prefix).
  'lib/week-plan-api.ts',
  // Copy-once record: caltracker.food.<userId>.copymarks.<workspaceId> (forgotten on Sign out with the food prefix).
  'lib/copy-marks.ts',
  'lib/workouts-api.ts',
  'lib/album-api.ts',
  'lib/use-food-regions.ts',
  'lib/use-units.ts',
  'lib/today-api.ts',
  'lib/use-messages.tsx',
  'lib/log-store.ts',
  'lib/amrap-scores.ts', // caltracker.amrapScores.<user> (AMRAP plan PR 4)
  'lib/use-new-stickers.ts',
  'lib/launch-cache.ts', // caltracker.today.claim.<user> (build 18)
  'lib/today-cache.ts', // caltracker.today.main.<user> (build 18)
  'lib/community-cache.ts', // caltracker.today.community / .feed.<user> (build 18)
  'lib/coach-pictures.ts', // caltracker.coachPictures.<user>.<workspace>: picture paths only
  'lib/signed-url-cache.ts', // caltracker.today.signedUrls.<user> (build 18)
  'lib/log-fixtures.ts', // test fixture store
  'lib/secure-storage.ts', // the encrypted session (sb-… keys; supabase signOut removes them)
  'lib/supabase.ts', // the PKCE verifier, through secure-storage
  'lib/device-secret.ts', // the per-install push secret in the Keychain (device-level, kept)
]);

describe('saved keys', () => {
  it('every caltracker.* name in the source is known (forgotten on Sign out unless a phone-wide setting)', () => {
    const found = new Set<string>();
    for (const f of files) {
      for (const m of f.text.matchAll(/['"`](caltracker\.[^'"`$]*)/g)) {
        const name = m[1];
        if (name !== undefined) found.add(name);
      }
    }
    const unknown = [...found].filter((n) => !KNOWN_NAMES.has(n));
    expect(unknown, 'New saved key: decide whether Sign out forgets it, then add it to KNOWN_NAMES').toEqual([]);
  });

  it('every phone-wide setting is spelled somewhere in the source', () => {
    for (const k of DEVICE_SETTING_KEYS) expect(KNOWN_NAMES.has(k)).toBe(true);
  });

  it('every file that writes to storage is known', () => {
    const writers = files.filter((f) => /\.(setItem|setItemAsync|multiSet|mergeItem|multiMerge)\(/.test(f.text)).map((f) => f.path);
    const unknown = writers.filter((p) => !KNOWN_WRITERS.has(p));
    expect(unknown, 'New storage writer: make its keys start with caltracker. and add the file to KNOWN_WRITERS').toEqual([]);
  });
});
