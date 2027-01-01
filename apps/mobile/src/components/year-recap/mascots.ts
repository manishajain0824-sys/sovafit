// The year recap's trail animals: Sova's six friends (owner-approved, 1 Jan 2027). The one lookup table for their
// pictures; Dark copies have their charcoal feet lifted to slate so they read on a dark sky (Rally needs none).
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- Metro needs literal require paths */
import type { ImageSourcePropType } from 'react-native';
import type { ThemeName } from '@caltracker/design-tokens';

const LIGHT: Record<string, ImageSourcePropType> = {
  'early-bird': require('../../../assets/images/recap-mascots/early-bird.webp'),
  'heavy-lifter': require('../../../assets/images/recap-mascots/heavy-lifter.webp'),
  'streak-keeper': require('../../../assets/images/recap-mascots/streak-keeper.webp'),
  'all-rounder': require('../../../assets/images/recap-mascots/all-rounder.webp'),
  'night-trainer': require('../../../assets/images/recap-mascots/night-trainer.webp'),
  comeback: require('../../../assets/images/recap-mascots/comeback.webp'),
};

const DARK: Record<string, ImageSourcePropType> = {
  'early-bird': require('../../../assets/images/recap-mascots/early-bird-dark.webp'),
  'heavy-lifter': require('../../../assets/images/recap-mascots/heavy-lifter-dark.webp'),
  'streak-keeper': require('../../../assets/images/recap-mascots/streak-keeper-dark.webp'),
  'all-rounder': require('../../../assets/images/recap-mascots/all-rounder-dark.webp'),
  'night-trainer': require('../../../assets/images/recap-mascots/night-trainer-dark.webp'),
};

/** The picture for a mascot slug (shared trailAnimal().mascot), or null for an unknown one. */
export function mascotImage(slug: string, scheme: ThemeName): ImageSourcePropType | null {
  return (scheme === 'dark' ? DARK[slug] : undefined) ?? LIGHT[slug] ?? null;
}
