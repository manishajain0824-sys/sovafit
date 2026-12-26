'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  REACTIONS,
  editSaveState,
  editWindowLeftMs,
  reactorInitials,
  type ErrorCode,
  type MenuItem,
  type MessageReactionRow,
  type ReactionKey,
  type ReactionPillModel,
} from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { isTouchDevice } from '@/lib/touch-device';
import { placeBeside, placePopover, type Box } from './place-popover';
import { CloseIcon, CopyIcon, DotsIcon, PencilIcon, SmileIcon, TrashIcon } from './message-icons';
import styles from './message-actions.module.css';

// The pieces of a group message's actions, as drawn in desk/coach-1..3 and desk/rare-2: the smiley and ··· buttons,
// the reaction row, the menu, the pill under a bubble, the who-reacted list and the edit bar.

export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};

const viewport = (): Box => ({ top: 0, left: 0, width: window.innerWidth, height: window.innerHeight });

/** Measures the popover once it is on screen and places it from the anchor; hidden until then. */
function usePlaced(anchor: Box, prefer: 'up' | 'down', align: 'start' | 'end') {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; side: 'up' | 'down' } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos(placePopover({ anchor, size: { width: r.width, height: r.height }, bounds: viewport(), prefer, align }));
  }, [anchor, prefer, align]);
  return { ref, pos, style: pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' as const } };
}

export type MenuOpen = {
  id: string;
  /** `react`: only the six reactions (the smiley); `actions`: only the menu (···); `both`: press and hold. */
  mode: 'react' | 'actions' | 'both';
  /** The button that opened it (mouse) or the whole bubble (press and hold). */
  anchor: Box;
  /** The bubble, to put the row above it and the menu under it on a touch screen. */
  bubble: Box;
  mine: boolean;
  items: MenuItem[];
  canReact: boolean;
  myReaction: ReactionKey | null;
  /** Opened with the keyboard: only then does the first button show its focus ring. */
  byKeyboard: boolean;
};

const LABEL: Record<MenuItem, string> = { copy: 'Copy', edit: 'Edit', delete: 'Delete message', remove: 'Remove message' };
const ICON: Record<MenuItem, () => ReactNode> = { copy: () => <CopyIcon />, edit: () => <PencilIcon />, delete: () => <TrashIcon />, remove: () => <TrashIcon /> };

function ReactionRow({ open, onReact, anchor, prefer, align }: { open: MenuOpen; onReact: (key: ReactionKey) => void; anchor: Box; prefer: 'up' | 'down'; align: 'start' | 'end' }) {
  const { ref, style } = usePlaced(anchor, prefer, align);
  return (
    <div ref={ref} role="group" aria-label="React to this message" className={styles.reactRow} style={style} data-testid="reaction-row">
      {REACTIONS.map((r) => (
        <button key={r.key} type="button" className={cx(styles.emoji, open.myReaction === r.key && styles.emojiMine)} aria-label={`React with ${r.label}`} aria-pressed={open.myReaction === r.key} onClick={() => onReact(r.key)}>
          <span aria-hidden="true">{r.emoji}</span>
        </button>
      ))}
    </div>
  );
}

function ActionMenu({ open, onPick, anchor, prefer, align }: { open: MenuOpen; onPick: (item: MenuItem) => void; anchor: Box; prefer: 'up' | 'down'; align: 'start' | 'end' }) {
  const { ref, style } = usePlaced(anchor, prefer, align);
  return (
    <div ref={ref} role="menu" aria-label="Message actions" className={styles.menu} style={style}>
      {open.items.map((item) => (
        <button key={item} type="button" role="menuitem" className={cx(styles.menuItem, (item === 'delete' || item === 'remove') && styles.menuDanger)} onClick={() => onPick(item)}>
          <span aria-hidden="true" className={styles.menuIcon}>{ICON[item]()}</span>
          {LABEL[item]}
        </button>
      ))}
    </div>
  );
}

/**
 * The floating reaction row and menu. With a mouse each opens from its own button, over the chat; on a touch screen
 * (press and hold, or ···) the row sits above the lifted bubble and the menu under it, over a dimmed chat.
 * Arrow keys move between the buttons, Esc and a tap outside close it, and Tab leaves it (the caller returns focus).
 * The first button always takes focus, but its ring shows only in keyboard use: on a tap it would read as "you picked this".
 */
export function MessageMenu({ open, touch, onReact, onPick, onClose }: { open: MenuOpen; touch: boolean; onReact: (key: ReactionKey) => void; onPick: (item: MenuItem) => void; onClose: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const [keys, setKeys] = useState(open.byKeyboard);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const showRow = open.canReact && (open.mode === 'react' || open.mode === 'both');
  const showMenu = open.items.length > 0 && (open.mode === 'actions' || open.mode === 'both');
  const align = open.mine && touch ? 'end' : 'start';
  const buttons = () => [...(layer.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  useEffect(() => {
    // The popovers are measured on their first paint; focus lands on the first button right after.
    const t = requestAnimationFrame(() => (buttons().find((b) => b.getAttribute('aria-pressed') === 'true') ?? buttons()[0])?.focus());
    return () => cancelAnimationFrame(t);
  }, []);
  useEffect(() => {
    const close = () => closeRef.current();
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    setKeys(true);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Tab') {
      onClose();
      return;
    }
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  };
  // Touch: the row above the bubble, the menu under it. Mouse: each from its own button.
  const rowAnchor = touch ? open.bubble : open.anchor;
  const menuAnchor = touch ? open.bubble : open.anchor;
  return (
    <div ref={layer} className={styles.layer} data-no-ring={keys ? undefined : ''} onKeyDown={onKeyDown}>
      <div className={touch ? styles.scrimDim : styles.scrim} aria-hidden="true" onPointerDown={onClose} />
      {showRow ? <ReactionRow open={open} onReact={onReact} anchor={rowAnchor} prefer="up" align={align} /> : null}
      {showMenu ? <ActionMenu open={open} onPick={onPick} anchor={menuAnchor} prefer={touch ? 'down' : 'up'} align={align} /> : null}
    </div>
  );
}

/** The small button beside a bubble (mouse) or by the time (touch): a smiley opens the row, ··· the menu. */
export function ToolButton({ kind, onOpen, label }: { kind: 'react' | 'more'; onOpen: (el: HTMLElement, byKeyboard: boolean) => void; label: string }) {
  return (
    <button type="button" className={cx(styles.tool, kind === 'react' ? styles.toolReact : styles.toolMore)} aria-label={label} aria-haspopup={kind === 'react' ? 'true' : 'menu'} data-tool={kind} onClick={(e) => onOpen(e.currentTarget, e.detail === 0)}>
      {kind === 'react' ? <SmileIcon /> : <DotsIcon />}
    </button>
  );
}

/** The pill under a bubble: each used emoji and the number of people (none for a single reaction). */
export function ReactionPill({ model, onOpen }: { model: ReactionPillModel; onOpen: (el: HTMLElement) => void }) {
  return (
    <button type="button" className={cx(styles.pill, model.mine && styles.pillMine)} aria-label={model.label} aria-haspopup="dialog" data-reaction-pill onClick={(e) => onOpen(e.currentTarget)}>
      <span aria-hidden="true" className={styles.pillEmoji}>{model.emojis.join('')}</span>
      {model.countLabel ? <span aria-hidden="true" className={styles.pillCount}>{model.countLabel}</span> : null}
    </button>
  );
}

/**
 * Who reacted, with each person's emoji. Your own row takes your reaction off (unless the group is archived).
 * A popover in the chat beside its message on a computer or iPad, a bottom sheet at phone width (CSS).
 */
export function WhoReacted({
  rows,
  viewerId,
  viewerName,
  nameOf,
  anchor,
  bounds,
  align,
  onSize,
  canTakeOff,
  onTakeOff,
  onClose,
}: {
  rows: MessageReactionRow[];
  viewerId: string;
  viewerName: string;
  nameOf: (userId: string) => string;
  /** The whole message (name, bubble and time): the list never covers it. */
  anchor: Box;
  /** The chat's message list: the list stays inside it, off the header and the write box. */
  bounds: Box;
  align: 'start' | 'end';
  /** Told the list's own height once, before it shows, so the caller can make room for it. */
  onSize?: ((height: number) => void) | undefined;
  canTakeOff: boolean;
  onTakeOff: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<ReturnType<typeof placeBeside> | null>(null);
  // Measured once: after that a `maxHeight` may have made the list lower than its content.
  const size = useRef<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!size.current) {
      const r = root.current?.getBoundingClientRect();
      if (!r) return;
      size.current = { width: r.width, height: r.height };
      onSize?.(r.height);
    }
    setPos(placeBeside({ anchor, size: size.current, bounds, align }));
  }, [anchor, bounds, align, onSize]);
  const [touch] = useState(isTouchDevice);
  const emoji = (key: ReactionKey | null) => REACTIONS.find((r) => r.key === key)?.emoji ?? '';
  const ordered = [...rows].sort((a, b) => Number(b.userId === viewerId) - Number(a.userId === viewerId) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  // The caller's onClose is a new function on every render (a live update re-renders): it is read through a ref, and
  // focus moves once, to the dialog itself, so it works with or without a button of your own to take a reaction off.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  // Hidden until it has its place, and a browser ignores focus() on a hidden element: so it waits for the place.
  const placed = pos !== null;
  useEffect(() => {
    if (placed) root.current?.focus();
  }, [placed]);
  useEffect(() => {
    const close = () => closeRef.current();
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, []);
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          onClose();
          return;
        }
        if (e.key !== 'Tab' || !root.current) return;
        // Tab stays inside the dialog (it is modal).
        const inside = [...root.current.querySelectorAll<HTMLElement>('button')];
        const first = inside[0];
        const last = inside.at(-1);
        const at = document.activeElement;
        if (!first || !last) {
          e.preventDefault();
        } else if (e.shiftKey && (at === first || at === root.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && at === last) {
          e.preventDefault();
          first.focus();
        } else if (at === root.current) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
    >
      <div className={cx(styles.scrim, styles.whoScrim)} aria-hidden="true" onPointerDown={onClose} />
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.who}
        style={pos ? ({ '--who-top': `${pos.top}px`, '--who-left': `${pos.left}px`, ...(pos.maxHeight === null ? {} : { '--who-max': `${pos.maxHeight}px` }) } as React.CSSProperties) : { visibility: 'hidden' }}
      >
        <span aria-hidden="true" className={styles.whoHandle} />
        <h3 id={titleId} className={styles.whoTitle}>
          {rows.length} {rows.length === 1 ? 'reaction' : 'reactions'}
        </h3>
        <ul className={styles.whoList}>
          {ordered.map((r) => {
            const mine = r.userId === viewerId;
            const name = mine ? viewerName : nameOf(r.userId);
            const person: ReactNode = (
              <>
                <span aria-hidden="true" className={styles.avatar}>{reactorInitials(name)}</span>
                <span className={styles.whoName}>
                  <strong>{mine ? 'You' : name}</strong>
                  {mine && canTakeOff ? <span className={styles.whoHint}>{touch ? 'Tap to take it off' : 'Click to take it off'}</span> : null}
                </span>
                <span aria-hidden="true" className={styles.whoEmoji}>{emoji(r.reaction)}</span>
              </>
            );
            return (
              <li key={r.userId}>
                {mine && canTakeOff ? (
                  <button type="button" className={styles.whoRow} aria-label={`You reacted ${REACTIONS.find((x) => x.key === r.reaction)?.label ?? ''}. Take it off`} onClick={onTakeOff}>
                    {person}
                  </button>
                ) : (
                  <div className={styles.whoRow} role="group" aria-label={`${mine ? 'You' : name} reacted ${REACTIONS.find((x) => x.key === r.reaction)?.label ?? ''}`}>
                    {person}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/**
 * Replaces the reply box while editing: "Edit message" with a ×, the words, and Save. On a computer Enter saves,
 * Shift+Enter starts a new line and Esc cancels; on a phone or iPad Return is a new line. Save is off while the words
 * are empty or unchanged, while a save is on its way, and once the 15 minutes are over (the words can still be copied).
 */
export function EditBar({
  original,
  createdAt,
  now = () => new Date().toISOString(),
  onCancel,
  onSave,
}: {
  original: string;
  createdAt: string;
  /** "Now" by the server's clock (the 15 minutes are counted by it); this computer's clock when not given. */
  now?: () => string;
  onCancel: () => void;
  /** Resolves to a refusal code, or null once saved. */
  onSave: (body: string) => Promise<ErrorCode | null>;
}) {
  const [draft, setDraft] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [leftMs, setLeftMs] = useState(() => editWindowLeftMs(createdAt, now()));
  const area = useRef<HTMLTextAreaElement>(null);
  const nowRef = useRef(now);
  useEffect(() => {
    nowRef.current = now;
  });
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    if (leftMs <= 0) return;
    // Clamped: a timer longer than ~24 days fires at once.
    const t = setTimeout(() => setLeftMs(editWindowLeftMs(createdAt, nowRef.current())), Math.min(leftMs + 50, 2_000_000_000));
    return () => clearTimeout(t);
  }, [leftMs, createdAt]);
  const state = editSaveState({ original, draft, saving, leftMs });
  const over = state === 'over';
  async function save() {
    if (state !== 'ok') return;
    setSaving(true);
    setError(null);
    const code = await onSave(draft.trim());
    setSaving(false);
    if (code === 'message_edit_too_late') setLeftMs(0);
    else if (code) setError(code);
  }
  return (
    <form
      className={styles.editBar}
      data-no-menu-button=""
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className={styles.editHead}>
        <span aria-hidden="true" className={styles.editIcon}><PencilIcon size={16} /></span>
        <span className={styles.editTitle}>Edit message</span>
        <button type="button" className={styles.editCancel} aria-label="Cancel editing" onClick={onCancel}>
          <CloseIcon size={18} />
        </button>
      </div>
      {over ? <ErrorText code="message_edit_too_late" className={styles.editError} /> : error ? <ErrorText code={error} className={styles.editError} /> : null}
      <div className={styles.editRow}>
        <textarea
          ref={area}
          className={styles.editInput}
          rows={1}
          maxLength={4000}
          aria-label="Message"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouchDevice()) {
              e.preventDefault();
              void save();
            }
          }}
        />
        <Button type="submit" size="compact" disabled={state !== 'ok'} pending={saving} phSafe>
          Save
        </Button>
      </div>
    </form>
  );
}
