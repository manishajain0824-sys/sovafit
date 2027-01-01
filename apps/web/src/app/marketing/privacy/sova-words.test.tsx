import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assistantSwitchWords } from '@caltracker/shared';
import { PRIVACY_LAST_UPDATED } from '../../(legal)/last-updated';

// What the privacy policy says about Sova, the coach assistant: the wording the product owner approved on
// 31 Dec 2026, word for word (the page uses curly quotes and apostrophes; straight ones compare equal here).
const source = readFileSync(join(import.meta.dirname, 'page.tsx'), 'utf8');
/** The page's words: tags and JSX spacing removed, curly quotes made straight, white space collapsed. */
const words = source
  .replace(/\{' '\}/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"')
  .replace(/\s+/g, ' ')
  .replace(/ ([.,:;)])/g, '$1');

const SERVICES =
  'Sova, the AI assistant for coaches: your coach can ask Sova, an AI assistant in Sovafit, about their clients. To answer, Sovafit sends what your coach types and the data needed for the question to Anthropic (the company behind Claude, in the United States): your name and whether you are active, when you joined and last trained, your workouts from the last 7 days (names, done or missed) and recent messages between you and your coach. ' +
  assistantSwitchWords.noticePlans +
  ' Photos, documents, health app readings, body measurements, email addresses and phone numbers are not looked up by Sova. Anthropic says it does not train its models on this data by default and normally deletes it within 30 days; content it flags for misuse can be kept longer.';
const TURNING_OFF =
  'Turning Sova off for your data: you can stop Sova looking up your data from then on, at any time in the app: Profile, then "My coach\'s AI assistant may read my data". What your coach types to Sova, or what is written in other people\'s messages that Sova reads, can still reach Anthropic and may mention you. Your coach can still see your data and help you as before.';
// Saved chats (migration 20270101030000_assistant_chats): approved by the product owner, plan 3.12.
const CHATS =
  "Your coach's conversations with the AI assistant can include details about you. They are saved in Sovafit so your coach can come back to them, and only that coach can read them. Chats linked to you are deleted when you leave your coach or delete your account, and every chat is deleted 90 days after its last message (backup copies expire within 12 months after that). A message Sova drafts is sent to you only when your coach confirms it.";

// Thumbs on Sova's answers (migration 20261231290000_assistant_feedback, drawing free-v1). Wording
// approved by the product owner on 1 Jan 2027.
const FEEDBACK =
  "When your coach rates an answer from Sova with a thumb up or down, we keep the kind of answer, the thumb and any reason they pick, linked to your coach's account. Your coach's question is kept only if they choose to share it with Sovafit; it may mention you, and only Sovafit staff can read it. We delete all of this after 30 days, and at once if your coach deletes their account.";

// A coach's own Sova use is coach account data (drawing admin-usage-v2, NOTES item 9, approved 1 Jan 2027).
const SOVA_USE = 'Sova use: how many times you used Sova each day and what it cost, kept 35 days, never what you asked.';

const COACH_CHATS = "Each of your assistant chats is deleted 90 days after its last message. Only you can see them. Sovafit staff don't read them. You can delete one chat or all of them at any time";

const section = (id: string) => {
  const from = source.indexOf(`id: '${id}'`);
  expect(from, id).toBeGreaterThan(-1);
  const next = source.indexOf("id: '", from + 1);
  return source.slice(from, next === -1 ? undefined : next).replace(/\s+/g, ' ');
};

describe('privacy policy: Sova', () => {
  it('says word for word what Sova sends to Anthropic, how to turn it off and what is saved', () => {
    expect(words).toContain(SERVICES);
    expect(words).toContain(TURNING_OFF);
    expect(words).toContain(CHATS);
  });

  it('says what is kept when a coach rates an answer, who reads it and for how long', () => {
    expect(words).toContain(`${CHATS} ${FEEDBACK}`);
    expect(section('service-providers')).toContain('When your coach rates an answer from Sova');
  });

  it('puts each part where it belongs', () => {
    expect(section('service-providers')).toContain('<b>Sova, the AI assistant for coaches:</b>');
    expect(section('who-can-see-it')).toContain('<b>Turning Sova off for your data:</b>');
    expect(section('service-providers')).toContain('conversations with the AI assistant can include details about you');
  });

  it('no longer says chats are not saved', () => {
    expect(words).not.toMatch(/does not save your coach/i);
  });

  it('no longer says Sovafit uses no artificial-intelligence services', () => {
    expect(words).not.toMatch(/no artificial-intelligence/i);
  });

  it('tells coaches what is kept about their own Sova use, in the coach part', () => {
    expect(words).toContain(SOVA_USE);
    const coach = source.slice(source.indexOf('<h3>If you are a coach</h3>'), source.indexOf('<h3>From everyone</h3>'));
    expect(coach).toContain('<b>Sova use:</b>');
    expect(coach).toContain('<b>Sova chats:</b>');
    expect(words).toContain(COACH_CHATS);
  });

  it('the terms make coaches the same promise', () => {
    const terms = readFileSync(join(import.meta.dirname, '../terms/page.tsx'), 'utf8').replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
    expect(terms).toContain(COACH_CHATS);
  });

  it('is dated the day the wording changed', () => {
    expect(PRIVACY_LAST_UPDATED).toBe('1 January 2027');
    expect(readFileSync(join(import.meta.dirname, '../terms/page.tsx'), 'utf8')).toContain('updated="1 January 2027"');
  });
});

// sovafit.app/privacy, the page people actually reach, says the same words.
describe('privacy page on sovafit.app/privacy: Sova', () => {
  const page = readFileSync(join(import.meta.dirname, '../../(legal)/privacy/page.tsx'), 'utf8')
    .replace(/\{' '\}/g, ' ')
    .split(/<[^>]*>/)
    .join(' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,:;)])/g, '$1');

  it('says what Sova sends to Anthropic, how to turn it off and what is saved', () => {
    expect(page).toContain(SERVICES);
    expect(page).toContain(TURNING_OFF);
    expect(page).toContain(CHATS);
  });

  it('says what is kept when a coach rates an answer', () => {
    expect(page).toContain(`${CHATS} ${FEEDBACK}`);
  });

  it('tells coaches what is kept about their own Sova use', () => {
    expect(page).toContain(`If you are a coach, Sovafit also keeps your ${SOVA_USE} ${COACH_CHATS}`);
  });
});
