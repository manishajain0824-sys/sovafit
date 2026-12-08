import type { TypicalSex } from '../metrics/meaning';

// Sex, optional (owner, 8 Dec 2026): set in Profile next to the date of birth, stored as profiles.sex and read through
// public.profile_sexes() (the person and their coaches only). Used only to show the matching "Typical for your age"
// line on Metrics. Never sent to analytics.

export const PROFILE_SEXES = ['female', 'male', 'prefer_not_to_say'] as const;
export type ProfileSex = (typeof PROFILE_SEXES)[number];

export const PROFILE_SEX_LABELS: Record<ProfileSex, string> = {
  female: 'Female',
  male: 'Male',
  prefer_not_to_say: 'Prefer not to say',
};

export function isProfileSex(v: unknown): v is ProfileSex {
  return typeof v === 'string' && (PROFILE_SEXES as readonly string[]).includes(v);
}

/** A stored value (or anything unknown) as the sex a typical range is shown for: none for "Prefer not to say". */
export function typicalSexOf(v: unknown): TypicalSex | null {
  return v === 'female' || v === 'male' ? v : null;
}

/** Profile's row value: "Female", "Prefer not to say", or "Add" when not answered. */
export function profileSexRowValue(v: unknown): string {
  return isProfileSex(v) ? PROFILE_SEX_LABELS[v] : 'Add';
}
