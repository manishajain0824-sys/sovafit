import type { HomeLayout } from './layout';

/** A change to the coach's layout (collapse a section, pick a period, Edit Home's Done), applied to the saved one. */
export type LayoutChange = (l: HomeLayout) => HomeLayout;

/**
 * Saves the coach's Home layout one change at a time (the last change wins on the server), and never over a layout
 * it hasn't read: until a read succeeded, Home shows the default layout, and saving that would replace the coach's
 * real order, hidden and collapsed sections. So while there is no good read, a save reads first and applies the
 * change to what it read. Resolves with the layout saved (show it: it may differ from the default on screen).
 */
export function createLayoutSaver({ load, save }: { load: () => Promise<HomeLayout>; save: (l: HomeLayout) => Promise<void> }) {
  // The layout as last read or changed here: what the server has, or will have once the save chain catches up.
  let base: HomeLayout | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  return {
    /** Home's first read succeeded with this layout. */
    loaded(l: HomeLayout) {
      base = l;
    },
    /** The layout as saved: the one read, or (after a failed read) read now. Edit Home opens on this, never on the
     * default shown after a failed read, so its Done can't save the default order over the coach's own. */
    ready(): Promise<HomeLayout> {
      const run = chain.then(async () => {
        if (!base) base = await load();
        return base;
      });
      chain = run.catch(() => undefined);
      return run;
    },
    apply(change: LayoutChange): Promise<HomeLayout> {
      const run = chain.then(async () => {
        if (!base) base = await load();
        const next = change(base);
        base = next;
        await save(next);
        return next;
      });
      chain = run.catch(() => undefined);
      return run;
    },
  };
}
