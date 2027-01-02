// "Message Sam", "make it shorter": the coach's own clear words, so a message draft is written once, with only that
// client's data, in a chat that holds other clients' (apps/web lib/sova/loop.ts). Strict on purpose: a wrong no only
// costs a second writing; the limits that keep clients apart do not depend on these.

const LEAD = String.raw`^\s*(?:(?:ok|okay|please|now|then|and|hey|sova|great|thanks|can you|could you|would you)[\s,.!]+)*`;
const WRITE = new RegExp(String.raw`${LEAD}(?:message|text|reply|respond|nudge|remind|congratulate|thank|tell(?!\s+(?:me|us)\b)|send|draft|write)\s+\S`, 'i');
const TONE = '(?:shorter|longer|briefer|simpler|friendlier|warmer|kinder|softer|firmer|funnier|(?:more|less) (?:formal|casual|friendly|direct|personal|pushy))';
const EDIT = new RegExp(
  String.raw`${LEAD}(?:make (?:it|that|this)\b|(?:rewrite|rephrase|reword|shorten|redo)\b|(?:(?:a )?(?:bit|little|lot|much|even) )?${TONE}\b|change (?:it|that|the (?:message|tone|words|wording|draft))\b|try again\b|another version\b|leave out\b)`,
  'i',
);

/** The coach asks for a message to a client to be written. */
export const wantsMessage = (question: string): boolean => WRITE.test(question);
/** The coach wants the message just drafted changed. */
export const editsMessage = (question: string): boolean => EDIT.test(question);
