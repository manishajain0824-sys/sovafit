import { describe, expect, it } from 'vitest';
import { EMPTY_FOOD_NOTES, FOOD_NOTE_OWN_LENGTH, FOOD_NOTE_OWN_MAX } from '@caltracker/shared';
import { foodNotesButton, foodNotesCopy, ownItemProblem, startingFoodNotes } from './food-notes-screen';

describe('foodNotesCopy', () => {
  it("names the coach by first name (mockup v18 screen 4)", () => {
    const c = foodNotesCopy('Maya');
    // Never a gendered pronoun for the coach (deliberate deviation from mockup v17's "she").
    expect(c.intro).toBe('Tell Coach Maya once. Every plan Coach Maya builds for you starts from this. About 30 seconds.');
    expect(c.intro).not.toMatch(/\b(she|he|her|his)\b/i);
    expect(c.footnote).toBe('Only you and Coach Maya see this. If you have an allergy, always check the ingredients yourself.');
    expect(c.send).toBe('Send to Coach Maya');
    // The Food tab card under Today's plan (MJ, 20 Dec, Q1).
    expect(c.prompt).toBe('Tell Coach Maya what you eat · 30 seconds');
    expect(foodNotesCopy(null).prompt).toBe('Tell your coach what you eat · 30 seconds');
    expect(Object.values(c).join(' ')).not.toMatch(/\b(she|he|her|his|him)\b/i);
    expect(c.sent).toBe('Sent to Coach Maya');
  });

  it('asks before clearing, and says what clearing does', () => {
    const c = foodNotesCopy('Maya');
    expect(c.clear).toBe('Clear my food notes');
    expect(c.clearTitle).toBe('Clear your food notes?');
    expect(c.clearBody).toBe('Coach Maya will no longer see them. This can’t be undone.');
    expect(c.cleared).toBe('Food notes cleared');
    expect(foodNotesCopy(null).clearBody).toBe('Your coach will no longer see them. This can’t be undone.');
  });

  it('says "your coach" with no coach name', () => {
    const c = foodNotesCopy(null);
    expect(c.intro).toBe('Tell your coach once. Every plan your coach builds for you starts from this. About 30 seconds.');
    expect(c.footnote).toBe('Only you and your coach see this. If you have an allergy, always check the ingredients yourself.');
    expect(c.send).toBe('Send to your coach');
  });
});

describe('ownItemProblem', () => {
  it('says the limits from the shared constants', () => {
    expect(ownItemProblem('too_long')).toBe(`Up to ${FOOD_NOTE_OWN_LENGTH} characters.`);
    expect(ownItemProblem('full')).toBe(`You can add up to ${FOOD_NOTE_OWN_MAX} of your own here.`);
    expect(ownItemProblem('duplicate')).toBe('You’ve added that already.');
    expect(ownItemProblem('blank')).toBeNull();
  });
});

describe('startingFoodNotes', () => {
  it('first visit: nothing picked, the time on 30 min', () => {
    expect(startingFoodNotes(null)).toEqual({ ...EMPTY_FOOD_NOTES, weeknightMinutes: 30 });
  });

  it('return visit: the saved answers, a missing time shown as 30 min', () => {
    const saved = { ...EMPTY_FOOD_NOTES, cannotEat: ['shellfish' as const], weeknightMinutes: 45 as const };
    expect(startingFoodNotes(saved)).toEqual(saved);
    expect(startingFoodNotes({ ...saved, weeknightMinutes: null }).weeknightMinutes).toBe(30);
  });
});

describe('foodNotesButton', () => {
  const copy = foodNotesCopy('Maya');

  it('first visit: "Send to Coach Maya", on even with nothing picked', () => {
    expect(foodNotesButton({ firstTime: true, dirty: false, busy: false, copy })).toEqual({ label: 'Send to Coach Maya', enabled: true, reason: null });
    expect(foodNotesButton({ firstTime: true, dirty: true, busy: true, copy })).toEqual({ label: 'Sending…', enabled: false, reason: null });
  });

  it('return visit: "Save changes", off with a reason until something changes', () => {
    expect(foodNotesButton({ firstTime: false, dirty: false, busy: false, copy })).toEqual({ label: 'Save changes', enabled: false, reason: 'Change an answer to save.' });
    expect(foodNotesButton({ firstTime: false, dirty: true, busy: false, copy })).toEqual({ label: 'Save changes', enabled: true, reason: null });
    expect(foodNotesButton({ firstTime: false, dirty: true, busy: true, copy })).toEqual({ label: 'Saving…', enabled: false, reason: null });
  });
});
