import { z } from 'zod';
import { ShareExercises, ShareSummary } from './share-summary';

// Limits and input checks for the community. The database enforces the same limits (20261106013000_community.sql);
// these give the apps friendly messages before a round trip.

export const POST_BODY_MAX = 2000;
export const COMMENT_BODY_MAX = 1000;
export const REPORT_NOTE_MAX = 500;
export const MAX_POST_PHOTOS = 4;

/** What a member can report to the coach. */
export const REPORT_TARGETS = ['post', 'comment', 'recipe'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = ['spam', 'harassment', 'inappropriate', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: 'Spam or selling',
  harassment: 'Bullying or harassment',
  inappropriate: 'Inappropriate content',
  other: 'Something else',
};

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

/** A personal best on a PR card, in kg (formatted for each reader's units). */
export const CardPr = z.object({
  exerciseName: z.string().min(1).max(120),
  prKind: z.enum(['heaviest', 'reps_at_weight', 'e1rm']),
  valueKg: z.number().positive(),
  reps: z.number().int().positive().nullable(),
});
export type CardPr = z.infer<typeof CardPr>;

/**
 * What the app asks to share: only which sticker or which workout. The database (create_community_post) builds the
 * card that is stored and shown from its own records (the zoo book, the workout log and its stored award) and refuses
 * any other key, so nothing on a card can be made up by the phone.
 */
export const CardRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('sticker'), stickerKey: z.string().min(1).max(100) }),
  // sticker false: no animal (on when missing). summary true: the Workout Summary goes on the card (off when missing, so older apps never share it unasked).
  z.strictObject({ kind: z.literal('workout'), logId: uuid, exercises: z.boolean().optional(), sticker: z.boolean().optional(), summary: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('pr'), logId: uuid }),
  // The author's own live share (community_recipes); sharing a recipe makes this post by itself.
  z.strictObject({ kind: z.literal('recipe'), shareId: uuid }),
]);
export type CardRequest = z.infer<typeof CardRequest>;

/**
 * A stored card, as the database built it. A workout card's volumeKg is copied from the workout's stored award (worked
 * out by award-workout with logVolumeKg); the database never adds it up and the phone can't send it. Cards built
 * before 2026-11-07, or from an award stored before then, have none. A sticker card's volumeKg and setCount are the
 * newest finished workout that earned it, read the same way (cards built before 2026-12-04 have none).
 */
export const CommunityCard = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sticker'),
    stickerKey: z.string().min(1),
    shiny: z.boolean(),
    count: z.number().int().positive(),
    // From the newest finished workout that earned the sticker (20261204100000): its stored award's volume and its
    // finished sets. Null when there is none or it has no volume; missing on cards built before then.
    volumeKg: z.number().nonnegative().nullable().optional(),
    setCount: z.number().int().nonnegative().nullable().optional(),
    /** Which earning those numbers are: the newest finished one, or (no award names the sticker) the first. */
    numbersFrom: z.enum(['latest', 'first']).nullable().optional(),
  }),
  z.object({
    kind: z.literal('workout'),
    logId: uuid,
    workoutName: z.string(),
    finishedAt: z.string().nullable(),
    exerciseCount: z.number().int().nonnegative(),
    setCount: z.number().int().nonnegative(),
    stickerKey: z.string().nullable(),
    multiple: z.number().positive().nullable(),
    shiny: z.boolean(),
    volumeKg: z.number().nonnegative().nullable().optional(),
    /**
     * With a sticker (20261205950000): this workout first earned it (true: NEW STICKER!), the author already had it
     * (false), or unknown (null). Missing on cards built before then: the apps show no NEW bubble.
     */
    firstEarn: z.boolean().nullable().optional(),
    /**
     * The Workout Summary the author saw, so the post looks like it (the 20261221700000 migration): the headline and the total
     * this time against last time. Copied from the stored award (award-workout works it out). Missing on cards built before.
     */
    summary: ShareSummary.nullable().optional(),
    /** Each exercise's best set this time and last time: a separate field so it can be dropped on its own. */
    summaryExercises: ShareExercises.nullable().optional(),
  }),
  z.object({
    kind: z.literal('pr'),
    logId: uuid,
    workoutName: z.string(),
    finishedAt: z.string().nullable(),
    prs: z.array(CardPr).min(1).max(5),
  }),
  // A shared recipe (20261230500200): the numbers are per serving, and they, the times and the
  // servings are copied from the share. App builds from before
  // this kind read it as no card.
  z.object({
    kind: z.literal('recipe'),
    shareId: uuid,
    name: z.string().min(1),
    kcal: z.number().nonnegative(),
    proteinG: z.number().nonnegative(),
    prepMinutes: z.number().nonnegative().nullable(),
    cookMinutes: z.number().nonnegative().nullable(),
    servings: z.number().positive(),
    thumbPath: z.string().nullable(),
  }),
]);
export type CommunityCard = z.infer<typeof CommunityCard>;

/** Reads a stored card; null for anything that isn't a card this version understands. */
export function parseCard(value: unknown): CommunityCard | null {
  if (value === null || value === undefined) return null;
  const parsed = CommunityCard.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Reads a share request (the composer's route parameter); null when it isn't one. */
export function parseCardRequest(value: unknown): CardRequest | null {
  const parsed = CardRequest.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const PostInput = z
  .object({
    body: z.string().max(POST_BODY_MAX, `Posts can be up to ${POST_BODY_MAX} characters.`),
    photoCount: z.number().int().min(0).max(MAX_POST_PHOTOS, `Up to ${MAX_POST_PHOTOS} photos per post.`),
    card: CardRequest.nullable(),
  })
  .refine((p) => p.body.trim().length > 0 || p.photoCount > 0 || p.card !== null, {
    message: 'Write something or add a photo.',
    path: ['body'],
  });
export type PostInput = z.infer<typeof PostInput>;

export const CommentInput = z
  .string()
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, 'Write a comment first.')
      .max(COMMENT_BODY_MAX, `Comments can be up to ${COMMENT_BODY_MAX} characters.`),
  );

export const ReportInput = z.object({
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(REPORT_NOTE_MAX, `Keep it under ${REPORT_NOTE_MAX} characters.`),
});
export type ReportInput = z.infer<typeof ReportInput>;
