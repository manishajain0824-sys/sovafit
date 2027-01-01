import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// No renderer in this app, so the screens' switch and words are checked in the source, as the other wiring tests do.
const read = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
const invite = read('app/invite/[token].tsx');
const home = read('app/(app)/home.tsx');
const question = read('components/consent/agreement-question.tsx');

describe('with the switch off, today’s screens', () => {
  it('the join form keeps its own 18+ box and words', () => {
    expect(invite).toContain(`<TickBox testID="adult-tick" label="I'm 18 or older" on={adult} onToggle={toggleAdult} />`);
    expect(invite).toContain('wrapWhenLarge={consentOn}');
    expect(invite).toContain('health: !consentOn || health ? undefined');
    expect(invite).toContain('<ErrorText testID="join-error" code={error.code}>{error.text}</ErrorText>');
  });

  it('Join sends what the question was about: this link, or the coach shown on Home', () => {
    expect(invite).toContain('await join({ token })');
    expect(home).toContain('join: () => void joinCoach(pendingInvite)');
    expect(home).toContain('await join({ workspaceId: asked.workspaceId })');
  });

  it('joining while signed in asks nothing first, and Not now is today’s button', () => {
    expect(invite).toContain('useState<boolean | null>(consentOn ? null : false)');
    expect(invite).toContain('<TextButton testID="join-invite-not-now" title="Not now"');
    expect(home).toContain('<Card variant="l1" testID="join-invite-question">');
    expect(home).toContain('<TextButton testID="sign-out" title="Sign out"');
  });
});

describe('the drawn words of "One quick thing"', () => {
  it.each([
    'title="One quick thing"',
    'We now ask everyone for this, so you know what your coach can see and use. We only ask once.',
    'No connection. You can carry on: we’ll save your answer when you’re back online.',
    'title="Continue"',
    'title="Sign out"',
    'title="Delete account"',
  ])('%s', (words) => {
    expect(question).toContain(words);
  });

  it('starts with the box empty', () => {
    expect(question).toContain('const [ticked, setTicked] = useState(kept);');
    expect(invite).toContain('const [health, setHealth] = useState(false);');
    expect(home).toContain('const [health, setHealth] = useState(false);');
  });
});

describe('Delete account on "One quick thing" (approved 25 Dec 2026)', () => {
  const shell = read('components/auth-shell.tsx');
  it('sits on the page under the card, in every state, and only opens today’s delete screen', () => {
    expect(question).toContain('below={<PageLink testID="agreement-delete-account" title="Delete account" onPress={openDelete} />}');
    expect(question).toContain('onDelete();');
    expect(read('components/consent/agreement-gate.tsx')).toContain("router.push('/delete-account')");
    expect(shell).toMatch(/<\/Card>\s+\{below\}\s+<\/Screen>/);
  });
  it('is nowhere on the join screens', () => {
    expect(invite).not.toContain('PageLink');
    expect(home).not.toContain('PageLink');
  });
});
