import { describe, expect, it } from 'vitest';
import { assistantSwitchWords as words, namesAnyOf, offClientNamed } from '../../src/index';

const maya = { id: 'm', name: 'Maya Torres' };
const will = { id: 'w', name: 'Will Stone' };
const jose = { id: 'j', name: 'José Díaz' };
const ben = { id: 'b', name: 'Ben Ochoa' };

describe('offClientNamed', () => {
  it('finds a switched-off client by first or full name, in any case, next to punctuation', () => {
    for (const q of ['Draft a reply to Maya', 'summarise maya’s week', 'MAYA?', 'How is Maya  Torres doing?', "what did maya's messages say"]) expect(offClientNamed(q, [maya], [ben]), q).toBe(maya);
    expect(offClientNamed('How is jose?', [jose], [])).toBe(jose);
  });
  it('leaves other words and clients alone', () => {
    for (const q of ['Who needs me today?', 'How is Ben?', 'Mayan ruins', 'amaya']) expect(offClientNamed(q, [maya], [ben]), q).toBeNull();
    expect(offClientNamed('Draft a reply to Maya', [], [ben])).toBeNull();
  });
  it('a first name shared with a readable client counts only as the full name', () => {
    const other = { id: 'o', name: 'Maya Lopez' };
    expect(offClientNamed('How is Maya?', [maya], [other])).toBeNull();
    expect(offClientNamed('How is Maya Torres?', [maya], [other])).toBe(maya);
  });
  it('a name that is an everyday word needs its capital inside a sentence', () => {
    expect(offClientNamed('will Ben train today?', [will], [ben])).toBeNull();
    expect(offClientNamed('Will Ben train today?', [will], [ben])).toBeNull();
    expect(offClientNamed('Hi. Will Ben train?', [will], [ben])).toBeNull();
    expect(offClientNamed('Draft a reply to Will', [will], [ben])).toBe(will);
    expect(offClientNamed('will stone: how is he?', [will], [ben])).toBe(will);
  });
  it('a name with pattern characters is plain text', () => {
    expect(offClientNamed('How is (x+)+?', [{ id: 'x', name: '(x+)+ .*' }], [])).not.toBe(undefined);
    expect(offClientNamed('hello', [{ id: 'x', name: '.* .*' }], [])).toBeNull();
  });
});

describe('a question that may be shared', () => {
  const off = [{ name: 'Maya Torres' }, { name: 'Will O’Brien' }, { name: 'José Núñez' }, { name: '李小龙' }, { name: 'X' }];
  it.each(['How is Maya doing?', 'how is MAYA’s week', 'Mayas workouts', 'What about Torres?', 'Did Will train?', 'will it rain', "Is O'Brien ok", 'jose missed', 'NUNEZ', '李小龙怎么样', 'maya\n torres'])('%s names one', (q) => expect(namesAnyOf(q, off)).toBe(true));
  it.each(['Who needs me today?', 'How is Jordan doing?', 'mayan food', 'X', ''])('%s names nobody', (q) => expect(namesAnyOf(q, off)).toBe(false));
  it('nobody is off', () => expect(namesAnyOf('How is Maya?', [])).toBe(false));
});

describe('the words', () => {
  it('say what Sova uses to build plans, as the product owner approved', () => {
    expect(words.noticePlans).toBe('Sova also uses your calorie targets, meal and workout plans and food notes to build plans for your coach. Anything written in your messages is included.');
  });
  it('name the coach or the client, and guess no one’s pronouns', () => {
    const all = Object.values(words).flatMap((w) => (typeof w === 'function' ? w('Dan') : w));
    for (const w of all) expect(w).not.toMatch(/\b(he|him|his|she|her|hers)\b/i);
    expect(words.rowOn('Dan')).toContain('your messages with Dan');
    expect(words.answer('Maya')).toContain('Maya has turned off AI');
  });
  it('a coach whose name isn’t known is "Your coach", small inside a sentence', () => {
    const all = [words.rowOn(null), words.rowOff(null), words.noticeTitle(null), words.noticeLead(null), ...words.noticeReads(null), words.noticeProvider(null), words.noticeFine(null)];
    for (const w of all) {
      expect(w).not.toMatch(/null/);
      expect(w).not.toMatch(/[a-z,] Your coach/);
      expect(w).not.toMatch(/(^|\. )your coach/);
    }
    expect(words.noticeTitle(null)).toBe('Your coach now has an AI assistant, Sova');
    expect(words.rowOn(null)).toContain('your messages with your coach,');
  });
});
