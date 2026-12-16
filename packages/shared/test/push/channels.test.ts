import { describe, expect, it } from 'vitest';
import { DEFAULT_PUSH_CHANNEL, PUSH_CHANNELS, PUSH_TYPES, pushChannelFor } from '../../src';

describe('Android push channels', () => {
  it('has fixed ids (renaming one loses every user\'s per-channel settings)', () => {
    expect([DEFAULT_PUSH_CHANNEL.id, ...PUSH_CHANNELS.map((c) => c.id)]).toEqual(['default', 'workouts', 'coach', 'community']);
    expect(PUSH_CHANNELS.map((c) => c.name)).toEqual(['Workouts', 'Your coach', 'Community']);
  });

  it('puts every push type in its Settings group\'s channel', () => {
    const ids = new Set(PUSH_CHANNELS.map((c) => c.id));
    for (const t of PUSH_TYPES) expect(ids.has(pushChannelFor(t) as never)).toBe(true);
    expect(pushChannelFor('message')).toBe('coach');
    expect(pushChannelFor('workout_assigned')).toBe('workouts');
    expect(pushChannelFor('community_activity')).toBe('community');
  });

  it('sends the test push and unknown types to default', () => {
    expect(pushChannelFor('test')).toBe('default');
    expect(pushChannelFor('nope')).toBe('default');
  });
});
