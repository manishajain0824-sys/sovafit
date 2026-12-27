import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// P18 (painter G7): the coach shell's chrome. The rail, the bell, the phone tab bar and the banners and toasts follow
// mockups/painter/G7-coach-shell-home.html; testIDs, hrefs and accessible names stay as they were.
let path = '/home';
vi.mock('next/navigation', () => ({ usePathname: () => path }));

const { NavLink } = await import('./nav-link');
const { PhoneTabBar } = await import('./phone-tab-bar');
const { NAV_ICONS } = await import('./nav-icons');

const css = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const coach = css('./coach.module.css');
const bell = css('./notifications/bell.module.css');

describe('rail item (nav link)', () => {
  it('marks the current page with aria-current and the current class; others have neither', () => {
    path = '/home';
    const on = renderToStaticMarkup(<NavLink href="/home" label="Home" icon="home" />);
    expect(on).toContain('aria-current="page"');
    expect(on).toMatch(/class="[^"]*navItemCurrent/);
    const off = renderToStaticMarkup(<NavLink href="/clients" label="Clients" icon="clients" />);
    expect(off).not.toContain('aria-current');
    expect(off).not.toMatch(/navItemCurrent/);
  });

  it('keeps href, label text, title and the unread aria-label', () => {
    path = '/clients';
    const html = renderToStaticMarkup(<NavLink href="/messages" label="Messages" icon="messages" badge={3} />);
    expect(html).toContain('href="/messages"');
    expect(html).toContain('aria-label="Messages, 3 unread"');
    expect(html).toContain('title="Messages"');
    expect(html).toContain('>Messages<');
    expect(html).toContain('>3<');
  });

  it('Profile is a person icon (no photo) with the same name and href', () => {
    path = '/profile';
    const html = renderToStaticMarkup(<NavLink href="/profile" label="Profile" icon="profile" />);
    expect(html).toContain('href="/profile"');
    expect(html).toContain('aria-label="Profile"');
    expect(html).toContain('<svg');
    expect(NAV_ICONS.profile).toBeTruthy();
  });

  it('shows 99+ above 99', () => {
    path = '/home';
    expect(renderToStaticMarkup(<NavLink href="/messages" label="Messages" icon="messages" badge={120} />)).toContain('99+');
  });
});

describe('phone tab bar', () => {
  const render = () =>
    renderToStaticMarkup(
      <PhoneTabBar ref={null} libraryRef={null} unread={2} moreOpen={false} onMore={() => {}} libraryOpen={false} onLibrary={() => {}} />,
    );

  it('has the five tabs, the Tabs landmark and the unread name; the current tab is aria-current', () => {
    path = '/clients';
    const html = render();
    expect(html).toContain('aria-label="Tabs"');
    for (const label of ['Home', 'Clients', 'Library', 'Messages', 'More']) expect(html).toContain(`>${label}<`);
    expect(html).toContain('aria-label="Messages, 2 unread"');
    expect(html).toMatch(/href="\/clients"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/clients"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/class="[^"]*tabOn[^"]*"[^>]*href="\/clients"|href="\/clients"[^>]*class="[^"]*tabOn/);
  });
});

describe('chrome styles follow the G7 mockup', () => {
  it('the rail is 96 px on every screen from the tablet breakpoint up', () => {
    expect(coach).toContain('grid-template-columns: calc(96px + env(safe-area-inset-left))');
    expect(coach).not.toContain('232px');
  });

  it('the current rail item and phone tab are a filled tile (selected fill, primary hairline, lift) with an accent icon', () => {
    expect(coach).toMatch(/\.navItemCurrent,\s*\.navItemCurrent:hover \{[^}]*background: var\(--ct-selected-tint\)[^}]*var\(--ct-shadow-sm\)[^}]*\}/);
    expect(coach).toMatch(/\.tabOn \.tabIcon \{[^}]*background: var\(--ct-selected-tint\)[^}]*var\(--ct-shadow-sm\)/);
    expect(coach).not.toMatch(/\.tabOn::before/);
  });

  it('the bell is a round card button, fixed top right of the page on desktop, and the page header keeps room for it', () => {
    expect(bell).toMatch(/\.bell \{[^}]*background: var\(--ct-card\)[^}]*border: 1px solid var\(--ct-card-edge\)[^}]*var\(--ct-shadow-sm\)/);
    expect(bell).toMatch(/\.sidebar \{ position: fixed;[^}]*top: calc\(var\(--coach-bell-top, 28px\) \+ env\(safe-area-inset-top\)\)/);
    expect(coach).toContain('--coach-bell-top: 28px');
    expect(coach).toContain('--coach-bell-room');
    expect(css('../../components/ui/layout.module.css')).toContain('padding-right: var(--coach-bell-room, 0px)');
    expect(css('./workouts/[id]/header.module.css')).toMatch(/\.topRow \{[^}]*padding-right: var\(--coach-bell-room, 0px\)/);
    expect(css('./messages/messages.module.css')).toMatch(/\.threadHead \{[^}]*padding-right: max\([^;]*var\(--coach-bell-room, 0px\)\)/);
    expect(css('./clients/[clientId]/assessments/assessments.module.css')).toMatch(/\.runHead \{[^}]*padding-right: var\(--coach-bell-room, 0px\)/);
  });

  it('warning banners keep an icon and their words, not only a border colour', () => {
    expect(readFileSync(new URL('../../components/billing/billing-banner.tsx', import.meta.url), 'utf8')).toMatch(/tone === 'warning' \? <svg[^>]*aria-hidden/);
    expect(readFileSync(new URL('../../components/trial-banner.tsx', import.meta.url), 'utf8')).toMatch(/'ended' \? <svg[^>]*aria-hidden/);
    for (const f of ['../../components/trial-banner.module.css', '../../components/billing/billing.module.css']) expect(css(f)).toContain('border-radius: var(--ct-radius-tile)');
  });

  it('banners are the card with the hairline and lift; toasts are inverted', () => {
    for (const f of ['../../components/trial-banner.module.css', '../../components/billing/billing.module.css']) {
      expect(css(f)).toMatch(/\.banner \{[^}]*border: 1px solid var\(--ct-card-edge\)[^}]*var\(--ct-shadow-sm\)/);
    }
    expect(css('../../components/forms/forms.module.css')).toMatch(/\.toast \{[^}]*background: var\(--ct-text\)[^}]*color: var\(--ct-bg\)/);
    expect(css('../../components/row-toast.module.css')).toMatch(/\.toast \{[^}]*background: var\(--ct-text\)[^}]*color: var\(--ct-bg\)/);
  });
});
