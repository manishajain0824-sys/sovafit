import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guardrail G1 (plan 3.3): model output reaches a write only through the coach's click on our Confirm card. The loop
// never imports the send, an action or a write; the only importer of the send is the Confirm card, and the only caller
// there is the Confirm button's click handler. Shell pages can't hold server actions, so nothing here imports one.

const SRC = join(__dirname, '..', '..');
const LIB = join(SRC, 'lib', 'sova');
const UI = join(SRC, 'components', 'sova');
const own = (dir: string) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => join(dir, f));
const FILES = [...own(LIB), ...own(UI)];

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]!);
}

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && /\.tsx?$/.test(c)) return c;
  return null;
}

function graph(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of importsOf(f)) {
      const r = resolveImport(f, spec);
      if (r) stack.push(r);
    }
  }
  return seen;
}

const isServerAction = (f: string) => /^\s*['"]use server['"]/m.test(readFileSync(f, 'utf8'));
const SEND = join(LIB, 'send.ts');
const WORKOUT = join(LIB, 'workout-confirm.ts');
/** Thumbs on an answer: the kind, the thumb, a reason, the question only when shared. Never a message or client data. */
const FEEDBACK = join(LIB, 'feedback.ts');
const MEAL = join(LIB, 'meal-confirm.ts');
const SETTINGS = join(LIB, 'settings-confirm.ts');
const SWITCH = join(LIB, 'switch-confirm.ts');
/** The coach's own chats with Sova: saved, opened, listed and deleted. Nothing about a client changes. */
const HISTORY = join(LIB, 'history.ts');
const WRITES = [SEND, WORKOUT, MEAL, SETTINGS, SWITCH, FEEDBACK, HISTORY];

describe('Sova: sending is reachable only from the Confirm button', () => {
  it('the loop, the read tools and the proxy call never reach the send, an action or a server module', () => {
    for (const entry of ['loop.ts', 'ready.ts', 'tools.ts', 'proxy.ts', 'reads.ts', 'render.ts', 'routes.ts', 'skill-base.ts', 'workout.ts', 'workout-reads.ts', 'workout-cards.ts', 'paste.ts', 'meal.ts', 'meal-reads.ts', 'meal-cards.ts', 'settings.ts', 'settings-reads.ts', 'settings-cards.ts', 'saved-chat.ts']) {
      const g = graph(join(LIB, entry));
      expect([...g].filter((f) => WRITES.includes(f) || isServerAction(f) || /actions\.tsx?$/.test(f)), entry).toEqual([]);
    }
  });

  it('only the Confirm card imports the send', () => {
    const importers = FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === SEND));
    expect(importers).toEqual([join(UI, 'confirm-card.tsx')]);
  });

  it('the Confirm card calls the send once, in the Confirm button’s click handler only', () => {
    const text = readFileSync(join(UI, 'confirm-card.tsx'), 'utf8');
    expect(text.match(/sendSovaCard\(/g)).toHaveLength(1);
    expect(text).toMatch(/async function onConfirm\(\) \{[^}]*sendSovaCard\(/s);
    expect(text.match(/onConfirm\b/g)).toHaveLength(2); // its definition and the Confirm button's onClick
    expect(text).toMatch(/onClick=\{\(\) => void onConfirm\(\)\}>\s*Confirm\s*</);
    expect(text).not.toMatch(/autoFocus|onKeyDown|<form/);
  });

  it('the workout write works the same way: one call per card, in its Confirm button only', () => {
    expect(FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === WORKOUT)).sort()).toEqual([join(UI, 'paste-confirm-card.tsx'), join(UI, 'workout-confirm-card.tsx')]);
    for (const file of ['workout-confirm-card.tsx', 'paste-confirm-card.tsx']) {
      const text = readFileSync(join(UI, file), 'utf8');
      expect(text.match(/confirmSovaWorkout\(/g), file).toHaveLength(1);
      expect(text, file).toMatch(/async function onConfirm\(\) \{[^}]*confirmSovaWorkout\(/s);
      expect(text.match(/onConfirm\b/g), file).toHaveLength(2);
      expect(text, file).toMatch(/<button[^>]*onClick=\{\(\) => void onConfirm\(\)\}>/);
      expect(text, file).not.toMatch(/autoFocus|onKeyDown|<form/);
    }
    // Its one write is the checked database function, and it never counts as a question to the model.
    const write = readFileSync(WORKOUT, 'utf8');
    expect([...write.matchAll(/\.rpc\(\s*'([a-z_]+)'/g)].map((m) => m[1])).toEqual(['assistant_create_workout']);
    expect(write).not.toMatch(/\.(insert|update|upsert|delete)\(|\.from\(|functions\.invoke/);
  });

  it('thumbs write one row through their own database function, and only from the drawer', () => {
    const text = readFileSync(FEEDBACK, 'utf8');
    expect([...text.matchAll(/\.rpc\(\s*'([a-z_]+)'/g)].map((m) => m[1])).toEqual(['assistant_send_feedback']);
    expect(text).not.toMatch(/\.(insert|update|upsert|delete)\(|\.from\(|functions\.invoke/);
    const importers = FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === FEEDBACK));
    expect(importers.sort()).toEqual([join(UI, 'ready-answer.tsx'), join(UI, 'sova-panel.tsx')].sort());
  });

  it('saved chats touch only their own tables, and only the drawer, its save and its list reach them', () => {
    const text = readFileSync(HISTORY, 'utf8');
    expect([...text.matchAll(/\.rpc\(\s*'([a-z_]+)'/g)].map((m) => m[1])).toEqual(['assistant_save_chat', 'assistant_take_chat_notices']);
    expect([...new Set([...text.matchAll(/\.from\(\s*'([a-z_]+)'/g)].map((m) => m[1]))]).toEqual(['assistant_threads']);
    expect(text).not.toMatch(/\.(insert|update|upsert)\(|functions\.invoke/);
    const importers = FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === HISTORY));
    expect(importers.sort()).toEqual([join(UI, 'saved-chats.tsx'), join(UI, 'sova-panel.tsx'), join(UI, 'use-saved-chat.ts')].sort());
    // A saved card is only shown: the list and the old chat import no card that can write.
    expect(importsOf(join(UI, 'saved-chats.tsx')).filter((s) => /card$|-flow|send|confirm/.test(s))).toEqual([]);
  });

  it('the meal plan writes work the same way: one card and one call each, in its Confirm button only', () => {
    expect(FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === MEAL)).sort()).toEqual([join(UI, 'meal-confirm-card.tsx'), join(UI, 'meal-end-card.tsx')]);
    for (const [file, call, other] of [['meal-confirm-card.tsx', 'confirmSovaMealPlan', 'endSovaMealPlan'], ['meal-end-card.tsx', 'endSovaMealPlan', 'confirmSovaMealPlan']] as const) {
      const text = readFileSync(join(UI, file), 'utf8');
      expect(text.match(new RegExp(`${call}\\(`, 'g')), file).toHaveLength(1);
      expect(text, file).not.toContain(other);
      expect(text, file).toMatch(new RegExp(`async function onConfirm\\(\\) \\{[^}]*${call}\\(`, 's'));
      expect(text.match(/onConfirm\b/g), file).toHaveLength(2);
      expect(text, file).toMatch(/<button[^>]*onClick=\{\(\) => void onConfirm\(\)\}>/);
      expect(text, file).not.toMatch(/autoFocus|onKeyDown|<form/);
    }
    const write = readFileSync(MEAL, 'utf8');
    expect([...write.matchAll(/\.rpc\(\s*'([a-z_]+)'/g)].map((m) => m[1])).toEqual(['assistant_assign_meal_plan', 'assistant_end_meal_plan']);
    expect(write).not.toMatch(/\.(insert|update|upsert|delete)\(|\.from\(|functions\.invoke/);
  });

  it('the settings writes work the same way: one card, one call, in its Confirm button only', () => {
    expect(FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === SETTINGS))).toEqual([join(UI, 'settings-confirm-card.tsx')]);
    const text = readFileSync(join(UI, 'settings-confirm-card.tsx'), 'utf8');
    expect(text.match(/confirmSovaSettings\(/g)).toHaveLength(1);
    expect(text).toMatch(/async function onConfirm\(\) \{[^}]*confirmSovaSettings\(/s);
    expect(text.match(/onConfirm\b/g)).toHaveLength(2);
    expect(text).toMatch(/<button[^>]*onClick=\{\(\) => void onConfirm\(\)\}>/);
    expect(text).not.toMatch(/autoFocus|onKeyDown|<form/);
    // Calories and plans only: nothing that touches sign-in, billing, deleting or who can see what.
    const write = readFileSync(SETTINGS, 'utf8');
    expect([...write.matchAll(/\.rpc\(\s*'([a-z_]+)'/g)].map((m) => m[1])).toEqual(['assistant_set_calories', 'assistant_set_temporary_goal', 'assistant_set_week_plan']);
    expect(write).not.toMatch(/\.(insert|update|upsert|delete)\(|\.from\(|functions\.invoke/);
  });

  it('the workout swap and units writes work the same way: one card, one call, in its Confirm button only', () => {
    expect(FILES.filter((f) => importsOf(f).some((s) => resolveImport(f, s) === SWITCH))).toEqual([join(UI, 'switch-confirm-card.tsx')]);
    const text = readFileSync(join(UI, 'switch-confirm-card.tsx'), 'utf8');
    expect(text.match(/confirmSovaSwitch\(/g)).toHaveLength(1);
    expect(text).toMatch(/async function onConfirm\(\) \{[^}]*confirmSovaSwitch\(/s);
    expect(text.match(/onConfirm\b/g)).toHaveLength(2);
    expect(text).toMatch(/<button[^>]*onClick=\{\(\) => void onConfirm\(\)\}>/);
    expect(text).not.toMatch(/autoFocus|onKeyDown|<form/);
    const write = readFileSync(SWITCH, 'utf8');
    expect([...write.matchAll(/\.rpc\(\s*'([a-z_]+)'/g)].map((m) => m[1])).toEqual(['assistant_set_client_swaps', 'assistant_swaps_on_for_all', 'assistant_set_my_units']);
    expect(write).not.toMatch(/\.(insert|update|upsert|delete)\(|\.from\(|functions\.invoke/);
  });

  it('no Sova file holds a server action, and only the send writes', () => {
    for (const f of FILES) {
      expect(isServerAction(f), f).toBe(false);
      if (WRITES.includes(f)) continue;
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/\.(insert|update|upsert|delete)\(/);
      // Read-only database functions only, called as GET.
      for (const m of text.matchAll(/\.rpc\(\s*'([a-z_]+)', \{[^}]*\}(?:, \{[^}]*\})?\)/g)) {
        expect(['assistant_read_clients', 'assistant_clients_off', 'assistant_read_finished', 'assistant_read_inbox', 'assistant_read_week', 'assistant_read_messages', 'assistant_meal_recipes', 'assistant_meal_foods', 'assistant_meal_clients', 'assistant_settings_client', 'assistant_client_swaps', 'assistant_swaps_overview', 'assistant_my_units'], f).toContain(m[1]);
        expect(m[0], f).toContain('{ get: true }');
      }
      expect(text.match(/\.rpc\(/g)?.length ?? 0, f).toBe([...text.matchAll(/\.rpc\(\s*'[a-z_]+', \{[^}]*\}, \{ get: true \}\)/g)].length);
      // Every read goes through those functions: a table read would not know who switched Sova off.
      expect(text, f).not.toMatch(/\.from\(\s*'/);
    }
    // The drawer reaches no server action either (shell pages are served without Next.js).
    for (const f of graph(join(UI, 'sova-launcher.tsx'))) expect(isServerAction(f), f).toBe(false);
  });
});
