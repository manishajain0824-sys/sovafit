import { describe, expect, it } from 'vitest';
import { collapsedSummaries } from './summary';

const overview = { activeClients: 6, pausedClients: 1, dueWorkouts: 17, doneWorkouts: 14, formsSent: 4, formsReturned: 3, newPrs: 5 };

describe('collapsedSummaries', () => {
  it('gives the mockup’s one-liners', () => {
    expect(
      collapsedSummaries({
        overview,
        upcoming: [{ clientName: 'Maya Reyes', dayLabel: 'Today' }],
        attentionClients: 4,
        activity: [{ text: 'Cora Lane finished Knee strengthening', when: '2 hours ago' }],
        pinned: 1,
      }),
    ).toEqual({
      overview: '6 clients · 82% · 5 PRs',
      upcoming: 'Maya Reyes, today',
      attention: '4 clients',
      activity: 'Cora Lane finished Knee strengthening · 2 hours ago',
      pinned: '1 form',
    });
  });

  it('empty and loading', () => {
    const s = collapsedSummaries({ overview: { ...overview, activeClients: 1, dueWorkouts: 0, doneWorkouts: 0, newPrs: 1 }, upcoming: [], attentionClients: 0, activity: [], pinned: 0 });
    expect(s).toEqual({ overview: '1 client · 1 PR', upcoming: 'Nothing planned', attention: 'Everyone’s on track', activity: 'Nothing yet', pinned: 'None pinned' });
    const loading = collapsedSummaries({ overview: null, upcoming: null, attentionClients: 0, activity: null, pinned: 0 });
    expect(loading.overview).toBeUndefined();
    expect(loading.upcoming).toBeUndefined();
    expect(loading.activity).toBeUndefined();
    // Forms that failed to load: no "None pinned".
    expect(collapsedSummaries({ overview: null, upcoming: null, attentionClients: 0, activity: null, pinned: null }).pinned).toBeUndefined();
    expect(collapsedSummaries({ overview: null, upcoming: [{ clientName: 'Leo Park', dayLabel: 'Friday' }], attentionClients: 1, activity: null, pinned: 2 })).toMatchObject({
      upcoming: 'Leo Park, Friday',
      attention: '1 client',
      pinned: '2 forms',
    });
  });
});
