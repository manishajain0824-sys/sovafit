import { describe, expect, it } from 'vitest';
import { editsMessage, wantsMessage } from '../../src/assistant';

describe('wantsMessage', () => {
  it('the coach asks for a message to be written', () => {
    for (const q of ['Message Sam', 'Nudge Sam about Friday', 'please send Sam a reply', 'Can you text Sam?', 'Ok, tell Sam well done', 'Draft a reply to Sam', 'Reply to Sam']) expect(wantsMessage(q), q).toBe(true);
  });
  it('a question about messages, or anything else, is not one', () => {
    for (const q of ['What was Sam’s last message?', 'Summarise Sam’s messages', 'Tell me about Sam', 'How is Sam?', 'Sam’s message', 'What should I reply to Sam?', '']) expect(wantsMessage(q), q).toBe(false);
  });
});

describe('editsMessage', () => {
  it('the coach changes the draft just shown', () => {
    for (const q of ['Make it shorter', 'shorter', 'a bit friendlier please', 'Rewrite it', 'Now make that warmer', 'Change the tone', 'Try again', 'Less formal', 'Leave out the last line']) expect(editsMessage(q), q).toBe(true);
  });
  it('anything else is not an edit', () => {
    for (const q of ['Who needs me today?', 'Change my units', 'Make a workout', 'More about Sam', 'Add an exercise', '']) expect(editsMessage(q), q).toBe(false);
  });
});
