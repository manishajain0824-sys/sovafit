import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_FEEDBACK_KINDS,
  ASSISTANT_FEEDBACK_QUESTION_MAX,
  ASSISTANT_FEEDBACK_REASONS,
  ASSISTANT_LIMITS,
  ASSISTANT_PAGES,
  localAnswer,
  localAnswerWords as words,
} from '../../src/index';

const sam = { id: 's', name: 'Sam Lee' };
const alex = { id: 'a', name: 'Alex Rivera' };
const jordanP = { id: 'jp', name: 'Jordan Park' };
const jordanE = { id: 'je', name: 'Jordan Ellis' };
const will = { id: 'w', name: 'Will Stone' };
const riley = { id: 'r', name: 'Riley Chen' };
const jose = { id: 'j', name: 'José Díaz' };
const clients = [sam, alex, jordanP, jordanE, will, jose];
const off = [riley];

const ask = (q: string, c = clients, o = off) => localAnswer(q, c, o);

describe('localAnswer: who needs me', () => {
  it.each(['Who needs me today?', 'who needs me', 'Who needs me now?', 'Who needs my attention today?', 'Who should I check on today?', '  WHO NEEDS ME TODAY  '])(
    '%s',
    (q) => expect(ask(q)).toEqual({ kind: 'who_needs_me' }),
  );
});

describe('localAnswer: what can you do', () => {
  it.each(['What can you do?', 'help', 'Help!', 'What can Sova do?', 'What can you help me with?'])('%s', (q) =>
    expect(ask(q)).toEqual({ kind: 'can' }),
  );
});

describe('localAnswer: one client’s week', () => {
  it.each([
    'How is Sam doing?',
    'how’s Sam doing',
    'How is Sam Lee doing this week?',
    'Sam’s week',
    "Sam's week?",
    'Summarise Sam’s week',
    'Summarize Sam Lee’s week',
    'How was Sam’s week?',
    'How did Sam do this week?',
    'How is sam',
  ])('%s', (q) => expect(ask(q)).toEqual({ kind: 'client_week', client: sam }));

  it('matches accents and an everyday-word name in the name slot', () => {
    expect(ask('How is Jose doing?')).toEqual({ kind: 'client_week', client: jose });
    expect(ask('How is Will doing?')).toEqual({ kind: 'client_week', client: will });
  });

  it('never guesses: a shared first name asks which one, with both rows', () => {
    expect(ask('How is Jordan doing?')).toEqual({ kind: 'which', name: 'Jordan', clients: [jordanP, jordanE], notIncluded: 0 });
  });

  it('the full name picks one of two clients with the same first name', () => {
    expect(ask('How is Jordan Ellis doing?')).toEqual({ kind: 'client_week', client: jordanE });
  });

  it('two clients with the very same full name: which one', () => {
    const twin = { id: 's2', name: 'Sam Lee' };
    expect(ask('Sam Lee’s week', [sam, twin])).toEqual({ kind: 'which', name: 'Sam Lee', clients: [sam, twin], notIncluded: 0 });
  });

  it('a first name shared with a switched-off client asks which one and lists only the readable one', () => {
    const rileyOn = { id: 'r2', name: 'Riley Park' };
    expect(ask('How is Riley doing?', [...clients, rileyOn])).toEqual({ kind: 'which', name: 'Riley', clients: [rileyOn], notIncluded: 1 });
  });

  it('an unknown name, or no name, goes to the AI', () => {
    expect(ask('How is Taylor doing?')).toBeNull();
    expect(ask('How is everyone doing?')).toBeNull();
    expect(ask('How is my client doing?')).toBeNull();
  });

  it('Summarise a week without a name asks which client', () => {
    expect(ask('Summarise a week')).toEqual({ kind: 'pick_client' });
    expect(ask('Summarise a client’s week')).toEqual({ kind: 'pick_client' });
  });
});

describe('localAnswer: clients who turned off AI', () => {
  it('by full or first name: the off answer, never a read', () => {
    expect(ask('How is Riley doing?')).toEqual({ kind: 'off', client: riley });
    expect(ask('Riley Chen’s week')).toEqual({ kind: 'off', client: riley });
  });

  it('even a lowercase first name in the name slot', () => {
    const wil = { id: 'w2', name: 'Will Moss' };
    expect(ask('how is will doing', [sam], [wil])).toEqual({ kind: 'off', client: wil });
  });

  it('who needs me never returns an off client (the intent carries no client)', () => {
    expect(ask('Who needs me today?')).toEqual({ kind: 'who_needs_me' });
  });
});

describe('localAnswer: where is X', () => {
  it('units and its synonyms', () => {
    for (const q of ['Where do I change units?', 'where can I change kg to lbs', 'Where do I set my units', 'How do I change units?', 'Where do I switch to pounds?']) {
      const a = ask(q);
      expect(a, q).toMatchObject({ kind: 'where', topic: 'units', route: '/profile', title: 'Profile', sub: 'Units' });
    }
    expect(ask('Where do I change units?')).toMatchObject({ line: 'Change them on your Profile page.' });
  });

  it.each([
    ['Where is my password?', 'security'],
    ['Where do I change my password', 'security'],
    ['Where are my messages?', 'messages'],
    ['Where is the exercise library?', 'exercises'],
    ['Where are my workouts?', 'workouts'],
    ['Where are programs?', 'programs'],
    ['Where is billing?', 'billing'],
    ['Where is my subscription', 'billing'],
    ['Where do I invite a client?', 'invite_client'],
    ['Where is the community?', 'community'],
    ['Where are my clients?', 'clients'],
  ] as const)('%s -> %s', (q, topic) => {
    const a = ask(q);
    expect(a).toMatchObject({ kind: 'where', topic, route: ASSISTANT_PAGES[topic].route });
  });

  it('an unknown place goes to the AI', () => {
    expect(ask('Where is the dashboard?')).toBeNull();
    expect(ask('Where do I change measurements?')).toBeNull();
  });
});

describe('localAnswer: how-to', () => {
  it('add an exercise: the drawing’s steps and the Exercises page', () => {
    for (const q of ['How do I add an exercise?', 'how do i create a new exercise', 'How can I make an exercise', 'How to add an exercise']) {
      expect(ask(q), q).toMatchObject({ kind: 'how_to', topic: 'add_exercise', route: '/exercises', title: 'Exercises', sub: 'Your library' });
    }
    const a = ask('How do I add an exercise?');
    expect(a && a.kind === 'how_to' && a.steps).toEqual([
      ['Open ', { b: 'Library' }, ', then ', { b: 'Exercises' }, '.'],
      ['Press ', { b: '+ New exercise' }, '.'],
      ['Add a name and primary muscles, then ', { b: 'Create exercise' }, '.'],
    ]);
  });

  it('invite a client: the Clients page steps', () => {
    for (const q of ['How do I invite a client?', 'How do I add a client?', 'how can i invite clients', 'How do I add a new client']) {
      expect(ask(q), q).toMatchObject({ kind: 'how_to', topic: 'invite_client', route: '/clients' });
    }
    const a = ask('How do I invite a client?');
    expect(a && a.kind === 'how_to' && a.steps).toEqual([
      ['Open ', { b: 'Clients' }, '.'],
      ['Press ', { b: '+ Invite client' }, '.'],
      ['Add their first name, last name and email, then ', { b: 'Send invite' }, '.'],
    ]);
  });

  it('other how-tos go to the AI', () => {
    expect(ask('How do I build a program?')).toBeNull();
  });
});

describe('localAnswer: anything unsure goes to the AI', () => {
  it.each([
    'Draft a reply to Sam',
    'Write to Sam',
    'Send Sam a message',
    'Why did Sam miss Friday?',
    'Compare Sam and Alex',
    'How is Sam and Alex doing?',
    'How is Sam doing? Then draft a reply',
    'Who needs me today and why?',
    'What are Sam’s numbers?',
    'How is Sam doing last month?',
    'Sam',
    '',
    '   ',
    'Who needs me today? Please also look at everyone who missed a workout in the last two weeks.',
  ])('%s', (q) => expect(ask(q)).toBeNull());

  it('a long question goes to the AI', () => {
    expect(ask(`Who needs me today${' '.repeat(70)}?`)).toEqual({ kind: 'who_needs_me' });
    expect(ask(`How is Sam doing, I wonder, this fine morning of the year?`)).toBeNull();
  });

  it('invisible characters are removed before matching', () => {
    expect(ask('Who\u200B needs me today?')).toEqual({ kind: 'who_needs_me' });
  });

  it('an off client named in any question gets the off answer only when the question is otherwise local', () => {
    expect(ask('Draft a reply to Riley')).toBeNull();
  });
});

describe('localAnswerWords (drawing free-v1)', () => {
  it('tag, thumbs and fallback', () => {
    expect(words.tag).toBe('Ready answer · no AI used');
    expect(words.helpful).toBe('Helpful');
    expect(words.notHelpful).toBe('Not helpful');
    expect(words.askInstead).toBe('Ask Sova instead');
    expect(words.askedInstead).toBe('You asked Sova instead.');
  });

  it('who needs me', () => {
    expect(words.needs(3)).toBe('3 clients need you today.');
    expect(words.needs(1)).toBe('1 client needs you today.');
    expect(words.needs(0)).toBe('Nobody needs you today.');
    expect(words.notIncluded(1)).toBe('Not included: 1 client who turned off AI.');
    expect(words.notIncluded(2)).toBe('Not included: 2 clients who turned off AI.');
    expect(words.read('3 clients')).toBe('What Sova read: 3 clients');
    expect(words.readClients(3)).toBe('3 clients');
    expect(words.readClients(0)).toBe('your clients');
  });

  it('one client’s week', () => {
    expect(words.week('Sam Lee', 3, 4, 2)).toBe('Sam Lee did 3 of 4 workouts this week and last trained 2 days ago.');
    expect(words.week('Sam Lee', 3, 4, null)).toBe('Sam Lee did 3 of 4 workouts this week.');
    expect(words.week('Sam Lee', 1, 1, 1)).toBe('Sam Lee did 1 of 1 workout this week and last trained yesterday.');
    expect(words.week('Sam Lee', 0, 0, 0)).toBe('Sam Lee has no workouts planned this week and last trained today.');
    expect(words.readWeek('Sam Lee')).toBe('Sam Lee’s week');
    expect(words.openPage).toBe('Open their page');
  });

  it('week tiles and pick rows', () => {
    expect(words.tiles.workouts).toBe('Workouts');
    expect(words.tiles.lastTrained).toBe('Last trained');
    expect(words.tiles.done(3, 4)).toBe('3 of 4');
    expect(words.tiles.days(2)).toBe('2 days');
    expect(words.tiles.days(1)).toBe('1 day');
    expect(words.tiles.days(0)).toBe('Today');
    expect(words.tiles.days(null)).toBe('30+ days');
    expect(words.lastTrained(12)).toBe('Last trained 12 days ago');
    expect(words.lastTrained(1)).toBe('Last trained yesterday');
    expect(words.lastTrained(null)).toBe('No workouts in 30 days');
  });

  it('which one and off', () => {
    expect(words.which('Jordan', 2)).toBe('Two clients are called Jordan. Which one?');
    expect(words.which('Sam', 12)).toBe('12 clients are called Sam. Which one?');
    expect(words.pickClient).toBe('Which client?');
    expect(words.searchClients).toBe('Search clients');
    expect(words.off('Riley Chen')).toBe('Riley Chen has turned off AI, so Sova can’t read their data.');
  });

  it('feedback box and daily limit', () => {
    expect(words.feedback.title).toBe('What was wrong? (optional)');
    expect(ASSISTANT_FEEDBACK_REASONS.map((r) => words.feedback.reasons[r])).toEqual(['Wrong answer', 'Wrong client', 'Not what I asked']);
    expect(words.feedback.share).toBe('Also share my question with Sovafit');
    expect(words.feedback.notice).toBe(
      'We keep the kind of answer, your thumb and the reason you pick, linked to your account. Your question is shared only if you tick this. It may include client names; Sovafit staff can read it for 30 days. Skip keeps only your thumb.',
    );
    expect([words.feedback.skip, words.feedback.send, words.feedback.thanks]).toEqual(['Skip', 'Send', 'Thanks for the feedback.']);
    expect(words.limit.left(0, 120)).toBe('0 of 120 uses left today. Ready answers still work.');
    expect(words.limit.used).toBe('You’ve used today’s questions. Drafting needs Sova’s AI, so try again tomorrow.');
    expect(words.limit.writeYourself).toBe('Write it yourself');
  });

  it('feedback kinds match the intents, plus ai; question cap matches the assistant’s', () => {
    expect([...ASSISTANT_FEEDBACK_KINDS]).toEqual(['who_needs_me', 'client_week', 'which', 'pick_client', 'off', 'where', 'how_to', 'can', 'ai']);
    expect(ASSISTANT_FEEDBACK_QUESTION_MAX).toBe(ASSISTANT_LIMITS.maxQuestionChars);
  });
});

describe('every coach page is found without AI', () => {
  it.each([
    ['where is my schedule', 'schedule'],
    ['where are recipes', 'recipes'],
    ['where are my meal plans', 'meal_plans'],
    ['where is corrective', 'corrective'],
    ['where do I find coaching plans', 'coaching_plans'],
    ['where is my profile', 'profile'],
  ] as const)('%s -> %s', (q, topic) => {
    expect(localAnswer(q, [], [])).toMatchObject({ kind: 'where', topic, route: ASSISTANT_PAGES[topic].route });
  });
});
