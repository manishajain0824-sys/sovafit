import { tintIndex } from '@caltracker/shared';

/**
 * Colours the threaded comments add (approved mock-up: sovafit-ops/mockups/comments-threads, Light and Dark).
 * The six avatar tints are a fixed table; a person's tint is chosen by their user id (tintIndex), so it is the same on every device.
 */
export type CommentColors = {
  /** The reader's own reaction chip and the reply target's wash. */
  mine: string;
  mineEdge: string;
  highlight: string;
  /** "@Name" and a reaction I made. */
  accent: string;
  dots: string;
  line: string;
  pill: string;
  pillText: string;
  tints: { bg: string; fg: string }[];
};

const LIGHT: CommentColors = {
  mine: '#EBD7C6',
  mineEdge: '#B8734F',
  highlight: '#E9DACA',
  accent: '#8F3A16',
  dots: '#5C5148',
  line: '#D6C5B4',
  pill: '#E4D5C4',
  pillText: '#665B52',
  tints: [
    { bg: '#E2B79A', fg: '#4F2410' },
    { bg: '#B5CDBE', fg: '#0F3B2E' },
    { bg: '#BFCAD8', fg: '#1F2F4A' },
    { bg: '#CBC6DE', fg: '#2F2A57' },
    { bg: '#E8C547', fg: '#3A2D00' },
    { bg: '#A9D0CB', fg: '#0B3B38' },
  ],
};
const DARK: CommentColors = {
  mine: '#4A3528',
  mineEdge: '#B8734F',
  highlight: '#241F1B',
  accent: '#D49A73',
  dots: '#9A8F85',
  line: '#39332E',
  pill: '#332E2A',
  pillText: '#A99D91',
  tints: [
    { bg: '#6B4430', fg: '#F5E6DA' },
    { bg: '#2F5A48', fg: '#E8F1EB' },
    { bg: '#34476A', fg: '#E6ECF6' },
    { bg: '#4A4570', fg: '#ECE9F7' },
    { bg: '#6E5808', fg: '#FFF6D6' },
    { bg: '#1F5551', fg: '#E3F3F1' },
  ],
};

export const commentColors = (scheme: 'light' | 'dark'): CommentColors => (scheme === 'dark' ? DARK : LIGHT);

/** The tint for a person's initials. */
export const tintFor = (scheme: 'light' | 'dark', userId: string) => commentColors(scheme).tints[tintIndex(userId)];
