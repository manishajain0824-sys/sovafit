import { ASSISTANT_PAGES, type AssistantPageTopic } from '@caltracker/shared';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HOW_TOS } from '@/app/(coach)/help/how-tos';
import { HOW_TO_TITLES, howToSteps } from './how-to';
import { runReadTool, type SovaReads } from './tools';

// "Where is it / how do I" (plan 3.5 task 8): every link the assistant can show is a real coach page, and the steps
// it gives are the Help page's own.

const app = fileURLToPath(new URL('../../app', import.meta.url));

/** True when some coach route group serves this path (route groups like "(list)" add no segment). */
function isCoachPage(route: string): boolean {
  const walk = (dir: string, parts: string[]): boolean => {
    if (!parts.length && existsSync(join(dir, 'page.tsx'))) return true;
    return readdirSync(dir, { withFileTypes: true }).some((e) => {
      if (!e.isDirectory()) return false;
      if (e.name.startsWith('(')) return walk(join(dir, e.name), parts);
      return e.name === parts[0] && walk(join(dir, e.name), parts.slice(1));
    });
  };
  return ['(coach)', '(coach-shell)'].some((group) => walk(join(app, group), route.slice(1).split('/')));
}

const noReads = {} as SovaReads;

describe('Sova "where is it"', () => {
  it('every page in the table is a real coach page', () => {
    for (const p of Object.values(ASSISTANT_PAGES)) expect(isCoachPage(p.route), p.route).toBe(true);
    expect(isCoachPage('/nope')).toBe(false);
  });

  it('knows the main coach pages', () => {
    const routes = new Set<string>(Object.values(ASSISTANT_PAGES).map((p) => p.route));
    for (const route of [
      '/home', '/clients', '/messages', '/schedule', '/activity', '/community', '/automations', '/plans',
      '/workouts', '/exercises', '/programs', '/calculators', '/planner',
      '/nutrition/recipes', '/nutrition/plans',
      '/assessments', '/assessments/in-person', '/assessments/inbody', '/assessments/corrective', '/assessments/forms',
      '/profile', '/subscription', '/help',
    ])
      expect(routes, route).toContain(route);
  });

  it('every how-to it points at is one the Help page has', () => {
    const titles = HOW_TOS.map((h) => h.title);
    for (const title of Object.values(HOW_TO_TITLES)) expect(titles).toContain(title);
    expect(Object.values(HOW_TO_TITLES).sort()).toEqual([...titles].sort());
  });

  it('gives the Help page’s steps with the link when there are some', async () => {
    const r = await runReadTool('find_page', { topic: 'invite_client' }, noReads, {});
    const data = JSON.parse(r.content) as { help_steps?: string[] };
    expect(r.content).not.toContain('/clients');
    expect(r.view).toMatchObject({ kind: 'link', href: '/clients' });
    expect(data.help_steps).toEqual(HOW_TOS.find((h) => h.title === 'Invite a client')!.steps);
    expect(r.clientIds).toEqual([]);
    expect(r.clientText).toBe(false);
  });

  it('gives only the link when Help has no steps', async () => {
    const r = await runReadTool('find_page', { topic: 'calculators' satisfies AssistantPageTopic }, noReads, {});
    expect(JSON.parse(r.content)).toEqual({ page: 'Library, Calculators', note: 'A link to it is shown to the coach.' });
    expect(howToSteps('calculators')).toBeNull();
    expect(howToSteps('javascript:alert(1)')).toBeNull();
  });
});
