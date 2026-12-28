'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sectionMenuNames, sectionTypesFromRow, type SectionType } from '@caltracker/shared';
import { notAContact } from '@/components/ui';
import { loadSectionTypes } from '@/app/(coach)/workouts/section-types-actions';
import styles from './builder.module.css';
import { useBackLayer } from '@/lib/open-layer';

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
  /** The row that opens the choices (the More menu's and the phone More sheet's "Section" row). */
  trigger: ReactNode;
  triggerClassName?: string;
  /** The workspace's section types when the page already has them (else they are read once the menu mounts). */
  types?: SectionType[] | undefined;
  /** Shows "Edit list…" and calls this after closing (the parent opens the window, so it outlives this menu). Left out on the phone: a pop-up can't open from inside the More sheet. */
  onEditList?: () => void;
  /** Opens with its choices showing (screenshots and tests). */
  defaultOpen?: boolean;
};

/**
 * "Section" in the builder's More: its row, and under it the workspace's section types (coach feedback #9: the coach
 * picks which show and adds their own; the built-in five until then), a "Custom…" text box, and "Edit list…" to change
 * the types (a workspace setting, SectionTypesDialog, opened by the parent). Escape in the Custom box goes back to the
 * list; Escape on the list closes it (and the menu around it).
 */
export function AddSectionMenu({ full, onAdd, trigger, triggerClassName, onEditList, types: given, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const [custom, setCustom] = useState(false);
  const [name, setName] = useState('');
  const [types] = useSectionTypes(given);
  const customButton = useRef<HTMLButtonElement>(null);
  const backToList = useRef(false);
  useEffect(() => {
    if (!custom && backToList.current) {
      backToList.current = false;
      customButton.current?.focus();
    }
  }, [custom]);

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
    <div
      className={styles.sectionMenu}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        if (custom) {
          // One step back: from the text box to the list. The menu around it stays open.
          e.stopPropagation();
          backToList.current = true;
          setCustom(false);
          setName('');
        } else close();
      }}
    >
      <button type="button" className={triggerClassName} aria-expanded={open} disabled={full} onClick={() => (open ? close() : setOpen(true))}>
        {trigger}
      </button>
      {open && !full ? (
        <div role="group" aria-label="Add a section" className={styles.sectionChoices}>
          {choices.map((p) => (
            <button key={p} type="button" className={styles.smallButton} onClick={() => add(p)}>
              {p}
            </button>
          ))}
          {!custom ? (
            <button type="button" ref={customButton} className={styles.smallButton} onClick={() => setCustom(true)}>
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
          {onEditList ? (
            <button
              type="button"
              className={styles.sectionTypesEdit}
              data-ph-capture-attribute-label="workout_section_types_edit"
              onClick={() => {
                close();
                onEditList();
              }}
            >
              Edit list…
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
