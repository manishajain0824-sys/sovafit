'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { sectionMenuNames, sectionTypesFromRow, type SectionType } from '@caltracker/shared';
import { Button, notAContact } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { loadSectionTypes } from '@/app/(coach)/workouts/section-types-actions';
import styles from './builder.module.css';
import { useBackLayer } from '@/lib/open-layer';
import { SectionTypesDialog } from './section-types-dialog';

/**
 * The workspace's section types: the ones the page already has, else read once on mount (the built-in five if that
 * fails, so the menu still works).
 */
export function useSectionTypes(given?: SectionType[]): [SectionType[] | null, (t: SectionType[]) => void] {
  const [types, setTypes] = useState<SectionType[] | null>(given ?? null);
  useEffect(() => {
    if (given) return;
    let live = true;
    loadSectionTypes()
      .then((t) => {
        if (live) setTypes(t);
      })
      .catch(() => {
        if (live) setTypes(sectionTypesFromRow(null));
      });
    return () => {
      live = false;
    };
  }, [given]);
  return [types, setTypes];
}

type Props = {
  /** True when the workout already has the most sections it can hold. */
  full: boolean;
  onAdd: (name: string) => void;
  /** The top bar: the choices open in a small panel below the button instead of pushing the page down. */
  popover?: boolean;
  /** The phone's More sheet: a big row instead of the button. */
  trigger?: ReactNode;
  triggerClassName?: string;
  /** The workspace's section types when the page already has them (else they are read once the menu mounts). */
  types?: SectionType[] | undefined;
  /** The trigger's ARIA role when the menu sits inside another menu. */
  triggerRole?: 'menuitem';
  /** With a trigger: shows "Edit list…" and calls this after closing (the parent opens the window, so it outlives this menu). */
  onEditList?: () => void;
  /** Opens with its choices showing (screenshots and tests). */
  defaultOpen?: boolean;
};

/**
 * "+ Section": a small panel with the workspace's section types (coach feedback #9: the coach picks which show and
 * adds their own; the built-in five until then), a "Custom…" text box, and "Edit list…" to change the types (a
 * workspace setting, SectionTypesDialog). Not in the phone's More sheet: a pop-up can't open from inside that sheet,
 * so the list is edited on a wider screen; the phone shows the same list.
 */
export function AddSectionMenu({ full, onAdd, popover = false, trigger, triggerClassName, triggerRole, onEditList, types: given, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const [custom, setCustom] = useState(false);
  const [name, setName] = useState('');
  const [types, setTypes] = useSectionTypes(given);
  const [editing, setEditing] = useState(false);

  const close = () => {
    setOpen(false);
    setCustom(false);
    setName('');
  };
  const add = (n: string) => {
    onAdd(n);
    close();
  };
  const choices = sectionMenuNames(types ?? sectionTypesFromRow(null));

  return (
    <div className={cx(styles.sectionMenu, popover && styles.sectionPopover)} onKeyDown={(e) => (e.key === 'Escape' ? close() : undefined)}>
      {trigger ? (
        <button type="button" role={triggerRole} className={triggerClassName} aria-expanded={open} disabled={full} onClick={() => (open ? close() : setOpen(true))}>
          {trigger}
        </button>
      ) : (
        <Button variant="secondary" aria-expanded={open} disabled={full} title={full && popover ? 'Use at most 10 sections.' : undefined} onClick={() => (open ? close() : setOpen(true))}>
          + Section
        </Button>
      )}
      {full && !popover ? <p className={styles.caption}>Use at most 10 sections.</p> : null}
      {open && !full ? (
        <div role="group" aria-label="Add a section" className={styles.sectionChoices}>
          {choices.map((p) => (
            <button key={p} type="button" className={styles.smallButton} onClick={() => add(p)}>
              {p}
            </button>
          ))}
          {!custom ? (
            <button type="button" className={styles.smallButton} onClick={() => setCustom(true)}>
              Custom…
            </button>
          ) : (
            <form
              className={styles.customSection}
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) add(name);
              }}
            >
              <input
                type="text"
                aria-label="Custom section name"
                {...notAContact('new-section')}
                maxLength={40}
                autoFocus
                className={styles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" className={styles.smallButton} disabled={name.trim() === ''}>
                Add section
              </button>
            </form>
          )}
          {trigger && !onEditList ? null : (
            <button
              type="button"
              className={styles.sectionTypesEdit}
              data-ph-capture-attribute-label="workout_section_types_edit"
              onClick={() => {
                close();
                if (onEditList) onEditList();
                else setEditing(true);
              }}
            >
              Edit list…
            </button>
          )}
        </div>
      ) : null}
      {editing ? (
        <SectionTypesDialog
          initial={types ?? sectionTypesFromRow(null)}
          onSaved={(t) => setTypes(t)}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </div>
  );
}
