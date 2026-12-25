import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The community feed loads as you scroll (MJ, 24 Dec 2026). These read the source, so a later edit cannot quietly go
// back to drawing every post at once, or let a page skip the rules about who sees what.
const src = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');
const screen = src('app/(app)/(tabs)/community.tsx');
const frame = src('components/ui/screen.tsx');
const hook = src('lib/use-community-feed.ts');
const api = src('lib/community-api.ts');
const footer = src('components/community/feed-footer.tsx');

describe('the community tab is a recycling list', () => {
  it('draws posts through ListScreen, never all at once', () => {
    expect(screen).toContain('<ListScreen');
    expect(screen).not.toMatch(/shown\.map\(/);
    expect(screen).not.toMatch(/<Screen\b/);
    expect(screen).toContain('keyOf={postKey}');
  });
  it('ListScreen is a FlatList that keeps only rows near the screen and asks for the next page before the end', () => {
    const list = frame.slice(frame.indexOf('export function ListScreen'));
    expect(list).toContain('<FlatList');
    expect(list).toContain('windowSize={7}');
    expect(list).toContain('initialNumToRender={4}');
    expect(list).toContain('onEndReached={onEndReached}');
    expect(list).toContain('onEndReachedThreshold={END_REACHED_SCREENS}');
    expect(frame).toMatch(/const END_REACHED_SCREENS = 1\.5;/);
  });
  it('keeps the tab frame: pull to refresh, second tab press to the top, and the reaction bubble’s scroll lock', () => {
    const list = frame.slice(frame.indexOf('export function ListScreen'));
    expect(list).toContain('<RefreshControl');
    expect(list).toContain('<ScrollToTopOnTabPress scrollRef={listRef} />');
    expect(list).toContain('<ScrollLockContext.Provider value={setScrollLocked}>');
    expect(list).toContain('scrollEnabled={!scrollLocked}');
  });
});

describe('paging on the screen', () => {
  it('the next page loads at the end of the list; pull to refresh goes back to the first page', () => {
    expect(screen).toContain('onEndReached={feed.loadOlder}');
    expect(screen).toMatch(/onRefresh=\{\(\) => \{[\s\S]*?restart\(\)[\s\S]*?\}\}/);
    expect(screen).not.toMatch(/onRefresh=\{\(\) => \{[\s\S]*?\bload\(\)[\s\S]*?\}\}\n\s+onEndReached/);
  });
  it('live changes and coming back reload the top and keep the place (no restart)', () => {
    expect(screen).toMatch(/useLive\([\s\S]*?\(\) => void load\(\),\n\s*\);/);
    expect(screen).toContain('const load = useCallback(() => reload().then(() => setNow(Date.now())), [reload]);');
    expect(screen).toMatch(/useFocusEffect\(\n\s+useCallback\(\(\) => \{\n\s+if \(opened\.current\) postChanged\(opened\.current\);\n\s+opened\.current = null;\n\s+void load\(\);\n\s+\}, \[load, postChanged\]\),/);
  });
  it('a post’s own change reads only that post again', () => {
    expect(screen).toContain('onChanged: () => onPostChanged(post.id)');
    expect(screen).toContain('onPostChanged={postChanged}');
  });
  it('the bottom shows the grey shapes or the failed line, and nothing at the end', () => {
    expect(screen).toContain("footer={community && ctx && older !== 'idle' && older !== 'end' ? <FeedFooter older={older} onRetry={feed.retryOlder} /> : undefined}");
    expect(footer).toContain("if (older === 'loading')");
    expect(footer).toContain('<Skeleton');
    expect(footer).toContain("export const OLDER_FAILED = 'Couldn’t load more posts.';");
    expect(footer).toContain('title="Try again"');
    expect(footer).toMatch(/return null;\n\}/);
  });
  it('the failed row wraps by itself: Try again drops under the line when the two do not fit', () => {
    expect(footer).toContain('<View testID="community-older-failed" style={[styles.row, styles.wrap, { gap: space[3] }]}>');
    // The line grows to fill the row when both fit (the button stays at the right edge), and is never squeezed: no flex: 1.
    expect(footer).toContain("<Text style={[text('caption'), styles.grow]}");
    expect(footer).toContain("wrap: { flexWrap: 'wrap' },");
    expect(footer).toContain('grow: { flexGrow: 1 },');
    expect(footer).not.toContain('useLargeText');
  });
  it('“No posts yet” and the empty filter line wait until there is nothing more to read', () => {
    expect(screen).toContain("{posts !== null && visible.length === 0 && older === 'end' ? (");
    expect(screen).toContain("{posts !== null && visible.length > 0 && shown.length === 0 && older === 'end' ? (");
    expect(screen).toMatch(/if \(loaded\) topUp\(shown\.length\);/);
  });
});

describe('who sees what is the same on every page', () => {
  it('blocked and reported posts are left out of everything that is loaded, then the filter applies', () => {
    expect(screen).toContain('const visible = useMemo(() => sortFeed(hideBlocked(posts ?? [], blocked)).filter((p) => !reported.has(p.id)), [posts, blocked, reported]);');
    expect(screen).toContain('const shown = useMemo(() => filterFeed(visible, filter, coaches), [visible, filter, coaches]);');
    expect(screen).toContain('data={community && ctx ? shown : NO_POSTS}');
  });
  it('every read goes through the feed query of this community (the database decides what comes back)', () => {
    expect(api).toContain('feedPageQuery(supabase, communityId, { before: null, limit })');
    expect(api).toContain('feedPinnedQuery(supabase, communityId)');
    expect(api).toContain('feedPageQuery(supabase, communityId, { before, limit, only })');
    expect(api).toContain('feedPostQuery(supabase, communityId, id)');
    expect(api).not.toMatch(/export async function loadFeed\(/);
  });
  it('one loader per person and community, closed when either changes; the saved copy goes through the signed-in check', () => {
    expect(hook).toMatch(/useEffect\(\(\) => \{\n\s+if \(!me \|\| !communityId\) return;/);
    expect(hook).toContain('loader.close();');
    expect(hook).toContain('}, [me, communityId]);');
    expect(hook).toContain('save: (posts) => void cacheFeed(me, communityId, posts),');
    expect(src('lib/community-cache.ts')).toMatch(/export async function cacheFeed[\s\S]*?if \(!isSignedInAs\(userId\)\) return;/);
  });
});

describe('someone I blocked', () => {
  it('is hidden in every loaded post at once, and the feed is read again', () => {
    expect(screen).toContain('sortFeed(hideBlocked(posts ?? [], blocked))');
    expect(screen).not.toContain('withoutBlocked(');
    expect(screen).toMatch(/onBlocked: \(id\) => \{\n\s+setBlocked\(new Set\(\[\.\.\.blocked, id\]\)\);\n\s+void load\(\);\n\s+\},/);
  });
  it('the check of what still exists also brings each post’s preview comment ids', () => {
    expect(api).toContain('comments: new Map(rows.map((r) => [r.id, (r.recent ?? []).map((c) => c.id)]))');
  });
});

