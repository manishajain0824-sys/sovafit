import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Source checks for the app-polish audit, group D (Feedback): the pure parts are tested next to their modules.
const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');
const app = (rel: string) => src(`app/(app)/${rel}`);

describe('D3 busy button', () => {
  const button = src('components/ui/button.tsx');
  it('uses buttonState and draws an ActivityIndicator while busy, in the label colour', () => {
    expect(button).toContain("from './button-state'");
    expect(button).toMatch(/state\.spinner \? <ActivityIndicator/);
    expect(button).toContain('accessibilityState={{ disabled: !state.interactive, busy }}');
  });
});

describe('D1 toast floats and fades out', () => {
  const toast = src('components/ui/toast.tsx');
  const screen = src('components/ui/screen.tsx');
  it('the toast fades out (toastFade) before it goes, and lets taps through', () => {
    expect(toast).toContain('toastFade(reduceMotion)');
    expect(toast).toContain('fade.outMs');
    expect(toast).toContain('pointerEvents="none"');
  });
  it('Screen draws its toast in a layer over the content, above the tab bar or footer', () => {
    expect(screen).toContain('toast?: ReactNode');
    expect(screen).toMatch(/<ToastLayer bottom=\{toastBottom\(/);
  });
  it.each([
    ['(tabs)/today.tsx', 'today-form-sent'],
    ['(tabs)/food.tsx', 'food-goals-saved'],
    ['log/[id]/summary.tsx', 'summary-save-toast'],
    ['meal-plan/review.tsx', 'review-toast'],
    ['meal-plan/index.tsx', 'meal-plan-hint'],
  ])('%s passes its toast to Screen, not into the scrolling content', (file, testID) => {
    const s = app(file);
    const at = s.indexOf(`testID="${testID}"`);
    expect(at).toBeGreaterThan(-1);
    const toastProp = s.lastIndexOf('toast={', at);
    expect(toastProp).toBeGreaterThan(-1);
    // The prop sits on <Screen …>, i.e. before the Screen's first child closes its opening tag.
    expect(s.lastIndexOf('<Screen', toastProp)).toBeGreaterThan(-1);
  });
  it('the sticker reveal floats its toast too', () => {
    expect(src('components/stickers/reveal-card.tsx')).toMatch(/<ToastLayer[^>]*>\s*<Toast message=\{toast\}/);
  });
});

describe('D2 errors are inline, never a ✓ toast', () => {
  it.each([
    ['(tabs)/food.tsx', 'plan-error', 'plan.error'],
    ['meal-plan/swap.tsx', 'swap-error', 'plan.error'],
    ['meal-plan/review.tsx', 'review-error', 'error'],
  ])('%s shows %s as ErrorText', (file, testID, value) => {
    const s = app(file);
    expect(s).toContain(`<ErrorText code="meal_plan_save_failed" testID="${testID}">{${value}}</ErrorText>`);
    expect(s).not.toMatch(new RegExp(`<Toast message=\\{${value.replace('.', '\\.')}\\b`));
  });
});

describe('D4 pull to refresh', () => {
  it('Messages uses the real refreshing state and a visible tint', () => {
    const s = app('messages/index.tsx');
    expect(s).not.toContain('refreshing={false}');
    expect(s).toContain('useRefreshing(');
    expect(s).toMatch(/<RefreshControl refreshing=\{pull\.refreshing\} onRefresh=\{pull\.onRefresh\} tintColor=\{palette\.ink\} \/>/);
  });
  it('the group chat tints its spinner so it shows on Dark', () => {
    expect(app('messages/group/[groupId].tsx')).toMatch(/<RefreshControl refreshing=\{thread\.refreshing\} onRefresh=\{thread\.refresh\} tintColor=\{palette\.ink\} \/>/);
  });
});

describe('D5 pressed states', () => {
  it.each([
    ['app/(app)/coach/chat.tsx', 1],
    ['app/(app)/messages/group/[groupId].tsx', 2],
    ['app/(app)/meal-plan/pick.tsx', 2],
    ['components/food/recipe-filters.tsx', 1],
    ['components/log-v2/sets-card.tsx', 1],
    ['components/messages/bubble.tsx', 2],
    ['components/community/reaction-bubble.tsx', 1],
  ])('%s gives its plain tappables the shared pressed fade', (file, n) => {
    const s = src(file);
    expect((s.match(/style=\{withPressed\(/g) ?? []).length).toBeGreaterThanOrEqual(n);
  });
});

describe('D6 one push per double tap', () => {
  it.each([
    'components/today/today-cards.tsx',
    'app/(app)/(tabs)/workouts.tsx',
    'app/(app)/(tabs)/community.tsx',
    'app/(app)/messages/index.tsx',
    'app/(app)/recipes/index.tsx',
  ])('%s opens rows and tiles through usePushOnce', (file) => {
    const s = src(file);
    expect(s).toContain("from '@/lib/use-push-once'");
    expect(s).toMatch(/const push = usePushOnce\(\);/);
  });
  it('the hook guards router.push with the tap guard', () => {
    const s = src('lib/use-push-once.ts');
    expect(s).toContain('createTapGuard(');
    expect(s).toMatch(/if \(allow\(\)\) router\.push\(href\)/);
  });
});
