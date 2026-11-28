# Home: pinned forms and Run an assessment

2026-11-28 · approved by the product owner (from coach Luis's feedback) · mockups:
`docs/design/mockups/home-pinned-forms.html` (+ `.png`), concept boards `home-run-in-person.html` (option B) and
`pinned-forms-edit.html`.

## Intent

In a session Luis wants to start an assessment or fill in one of his usual forms from Home, without going to
Assessments → Forms → ⋯ → Fill in myself. Home gets the same "Run an assessment" box as Assessments and a "Pinned
forms" card with a Fill in button per form.

## Scope

1. **Run an assessment** on Home, under the greeting: the existing `RunHero` (no copy), loaded by a shared server
   component that Assessments uses too.
2. **Pinned forms** card: the coach's pinned form templates in his order. Each row: form icon, name, outline
   ("4 sections · 33 questions"), **Fill in** (quiet button) and ⋯ (Unpin, Move up, Move down). Header: "Pinned forms"
   + count + **Edit**. Fill in opens the existing "Who is it for?" dialog (`FillInDialog`: a client, or Someone else
   with a typed name), then the existing fill-in screen `/assessments/forms/filled/[id]`.
3. **Edit** opens the `AdaptiveDialog` "Pinned forms on Home": `SearchBox` (smart search), "Pinned · N" (drag handle,
   or ↑/↓ keys on the handle, switch on) and "Other forms" (switch off). A switch pins/unpins at once (no Save); the
   footer confirms ("✓ Intake & goals pinned · Undo"). × / Esc / backdrop / swipe down / Back close it. Sheet on
   iPhone, centred on iPad and desktop.
4. Assessments → Forms → a form's ⋯: **Pin to Home** / **Unpin from Home** (toast with Undo).
5. Empty card: "Pin forms you fill in during sessions" + **Edit**.

Layout: desktop puts the two side by side; iPad and iPhone stack them (assessment first); on iPhone, when someone is
training, Training now comes first. The assessment box is a plain card on Home (Training now keeps the one gradient).
The whole pinned row starts Fill in; more than 5 pins show "Show all N"; no pins → "+ Pin a form"; no forms → "+ New
form". "Who is it for?" also offers "New person: <typed>". In the sheet a switched-off row stays dimmed in place until
the search changes, and pinned rows have ⋯ Move up / Move down besides the drag handle. Rev. 2 of the mockup shows all
of this.

## Non-goals

- Pinning assessments or anything other than form templates.
- Sharing pins between coaches of a workspace, or a workspace default set.
- A cap on how many forms can be pinned (a workspace has a handful of forms).
- Archiving forms (there is no archive; deleting a form removes its pins).

## Data model

New table `public.form_pins` (migration `20261128000400_form_pins.sql`):

| column | |
|---|---|
| `coach_id uuid` | default `auth.uid()`, → `auth.users` on delete cascade; not insertable by the client (column grants), so a coach only pins for himself |
| `workspace_id uuid` | → `workspaces` on delete cascade |
| `template_id uuid` | → `form_templates` on delete cascade (a deleted form drops off every pin list) |
| `position int` | ≥ 0; order on Home (ties broken by `created_at`) |
| `created_at timestamptz` | |

Primary key `(coach_id, template_id)`; index `(coach_id, workspace_id, position)` and `(template_id)`.

RLS (per coach user, inside a workspace he coaches):
- select / update / delete: `coach_id = auth.uid() and is_coach_of(workspace_id)`.
- insert: the same, and the template must belong to that workspace.
- grants: `authenticated` select, delete, insert `(workspace_id, template_id, position)`, update `(position)` only;
  `service_role` all. So nobody can move a pin to another workspace, template or coach.

Also (after review):
- `coach_two_step` restrictive policy, like every workspace table.
- `set_form_pin_order(p_workspace, p_ids)`: the new order in one statement (security invoker, so RLS applies); positions
  are renumbered 0…n-1. `pin_form(p_workspace, p_template, p_at)`: pin (or move) at a place in one call, used by Undo.
- A trigger on `workspace_members` deletes a coach's pins in a workspace when he is removed or stops being owner/staff.

pgTAP (`supabase/tests/form_pins.test.sql`): owner and staff each see only their own pins; another workspace's coach,
a client and anon see nothing and can't insert/update/delete; pinning another workspace's template fails; setting
`coach_id` fails; deleting a template removes its pins; a staff member removed from the workspace loses access.

## Approach

- **Shared logic** (`packages/shared/src/forms/pins.ts`, TDD): `pinnedFirst` (split templates into pinned in order and
  the rest), `movePin`, `movePinTo`, `addPin`, `removePin`. Pure, unit-tested.
- **Reads** (`apps/web/src/lib/form-pins.ts`): the coach's pinned template ids in order (coach session, RLS).
- **Actions** (`assessments/forms/pin-actions.ts`): `pinForm`, `unpinForm`, `setPinOrder(ids)`. Workspace and user from
  `requireCoach()`; ids checked as uuids; revalidate `/home` and `/assessments/forms`.
- **UI**: `home/pinned-forms.tsx` (card + menu + Fill in) and `home/pinned-forms-sheet.tsx` (Edit sheet). Optimistic:
  the change shows at once and rolls back with an inline error if the save fails. `assessments/run-assessment.tsx`
  (server) loads the box's data and renders `RunHero`; `AssessmentsTop` and Home both use it.
- **Tests**: unit (shared pins), pgTAP, Playwright `e2e/home-pinned-forms.spec.ts` at 390 / 820 / 1280 (pin from the
  sheet and from Forms ⋯, reorder by ⋯ and by keyboard on the handle, unpin, Fill in → Who is it for? → fill-in screen,
  Back closes the sheet, empty state).
