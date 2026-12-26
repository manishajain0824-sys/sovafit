import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FORM_QUESTION_HELP_MAX, FORM_SECTION_HELP_MAX, type FormDoc } from '@caltracker/shared';

// Help lines survive the builder's real save path (saveForm, then the page's loadFormTemplate) and "Duplicate"
// (createForm with copyOf). The table is an in-memory stand-in for form_templates: what saveForm writes is what loads.

type Row = { id: string; workspace_id: string; name: string; doc: unknown; ready_made: boolean; updated_at: string };
const rows = new Map<string, Row>();
let tick = 0;
const NEW_ID = '00000000-0000-4000-8000-0000000000aa';

function table() {
  const filters: Array<[string, unknown]> = [];
  let patch: Partial<Row> | null = null;
  let insert: Partial<Row> | null = null;
  const match = () => [...rows.values()].filter((r) => filters.every(([c, v]) => (r as Record<string, unknown>)[c] === v));
  // Rows go through JSON as in a jsonb column, so nothing in-memory can leak past the database.
  const stored = (r: Row) => JSON.parse(JSON.stringify(r)) as Row;
  const b = {
    select: () => b,
    eq: (c: string, v: unknown) => {
      filters.push([c, v]);
      return b;
    },
    update: (p: Partial<Row>) => {
      patch = p;
      return b;
    },
    insert: (p: Partial<Row>) => {
      insert = p;
      return b;
    },
    maybeSingle: () => Promise.resolve({ data: match()[0] ? stored(match()[0]!) : null, error: null }),
    single: () => {
      const row: Row = { id: NEW_ID, ready_made: false, updated_at: `t${++tick}`, workspace_id: '', name: '', doc: null, ...insert };
      rows.set(row.id, stored(row));
      return Promise.resolve({ data: { id: row.id }, error: null });
    },
    then: (ok: (r: unknown) => unknown) => {
      const hit = match();
      for (const r of hit) rows.set(r.id, stored({ ...r, ...patch, updated_at: `t${++tick}` }));
      return Promise.resolve({ data: hit.map((r) => ({ updated_at: rows.get(r.id)!.updated_at })), error: null }).then(ok);
    },
  };
  return b;
}
const supabase = { from: () => table() };

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: vi.fn() }));

const { saveForm, createForm } = await import('./actions');
const { loadFormTemplate } = await import('@/lib/forms');

const ID = '00000000-0000-4000-8000-000000000001';
const DOC: FormDoc = {
  v: 1,
  sections: [
    {
      id: 's1',
      title: 'Goals & Motivation',
      help: 'Help us understand what you want to achieve and what drives you.',
      questions: [
        { id: 'why', title: 'What motivated you?', type: 'text', required: false, help: "Tell us what's driving you to get support right now." },
        { id: 'goal', title: 'Main goal?', type: 'single', required: true, options: [{ id: 'a', label: 'Strength' }] },
      ],
    },
  ],
};
const load = async (id = ID) => (await loadFormTemplate(supabase as never, 'ws', id))!.doc!;

beforeEach(() => {
  rows.clear();
  rows.set(ID, { id: ID, workspace_id: 'ws', name: 'Intake', doc: { v: 1, sections: [{ id: 's1', title: 'Goals', questions: [] }] }, ready_made: false, updated_at: 't0' });
});

describe('saving help lines', () => {
  it('keeps question and section help lines through save and reload', async () => {
    expect(await saveForm(ID, { name: 'Intake', doc: DOC })).toMatchObject({ ok: true });
    const doc = await load();
    expect(doc).toEqual(DOC);
    expect(doc.sections[0]!.questions[1]).not.toHaveProperty('help');
  });
  it('still loads a form saved before help lines existed', async () => {
    const doc = await load();
    expect(doc.sections[0]).toEqual({ id: 's1', title: 'Goals', questions: [] });
  });
  it('saves a blank help line as none', async () => {
    const odd = structuredClone(DOC) as { sections: Array<{ help?: string; questions: Array<{ help?: string }> }> };
    odd.sections[0]!.help = '   ';
    odd.sections[0]!.questions[0]!.help = '';
    expect(await saveForm(ID, { name: 'Intake', doc: odd })).toMatchObject({ ok: true });
    const doc = await load();
    expect(doc.sections[0]).not.toHaveProperty('help');
    expect(doc.sections[0]!.questions[0]).not.toHaveProperty('help');
    expect(JSON.stringify(rows.get(ID)!.doc)).not.toContain('"help"');
  });
  it('refuses a help line it would have to drop (too long, not text), and writes nothing', async () => {
    const before = JSON.stringify(rows.get(ID));
    for (const [where, help] of [
      ['question', 'x'.repeat(FORM_QUESTION_HELP_MAX + 1)],
      ['section', 'x'.repeat(FORM_SECTION_HELP_MAX + 1)],
      ['question', 7],
      ['section', null],
    ] as const) {
      const odd = structuredClone(DOC) as { sections: Array<{ help?: unknown; questions: Array<{ help?: unknown }> }> };
      if (where === 'section') odd.sections[0]!.help = help;
      else odd.sections[0]!.questions[0]!.help = help;
      expect(await saveForm(ID, { name: 'Intake', doc: odd })).toEqual({ ok: false, code: 'form_invalid' });
    }
    expect(JSON.stringify(rows.get(ID))).toBe(before);
  });
  it('keeps them on a duplicated form', async () => {
    await saveForm(ID, { name: 'Intake', doc: DOC });
    expect(await createForm(ID)).toEqual({ ok: true, id: NEW_ID });
    expect(rows.get(NEW_ID)!.name).toBe('Intake copy');
    expect(await load(NEW_ID)).toEqual(DOC);
  });
});
