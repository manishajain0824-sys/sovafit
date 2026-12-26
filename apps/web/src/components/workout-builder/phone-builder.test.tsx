import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { addStraightBlocks, type WorkoutDoc } from '@caltracker/shared';
import type { BlockActions } from './block-editor';
import { PhoneExerciseEditor, type Card } from './phone-builder';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('the phone exercise editor', () => {
  it('always shows Tempo, Each side and the note (nothing folded away)', () => {
    const doc: WorkoutDoc = addStraightBlocks({ id: id(), name: 'W', notes: null, sections: [], blocks: [] }, [{ id: id(), name: 'Doorway Pec Stretch', trackingType: 'reps_time' }], id, 1);
    const block = doc.blocks[0]!;
    const card: Card = { key: block.id, block, badge: '1', title: 'Doorway Pec Stretch', line: '1 set', link: null };
    const noop = () => {};
    const actions = new Proxy({}, { get: () => noop }) as unknown as BlockActions;
    const html = renderToStaticMarkup(
      <PhoneExerciseEditor card={card} place={0} count={1} onGo={noop} onClose={noop} units="lb" errors={new Map()} actions={actions} restOff={new Set()} places={[]} sectionTargets={[]} />,
    );
    expect(html).not.toContain('<details');
    expect(html).not.toContain('Tempo, each side, note');
    expect(html).toContain('aria-label="Tempo for Doorway Pec Stretch"');
    expect(html).toContain('aria-label="Each side for Doorway Pec Stretch"');
    expect(html).toContain('placeholder="Exercise note (optional)"');
  });

  it('draws a notice (the Undo toast) inside the full-screen window, just above Done, where it is on top and tappable', () => {
    const doc: WorkoutDoc = addStraightBlocks({ id: id(), name: 'W', notes: null, sections: [], blocks: [] }, [{ id: id(), name: 'Pec Stretch', trackingType: 'reps_time' }], id, 1);
    const block = doc.blocks[0]!;
    const card: Card = { key: block.id, block, badge: '1', title: 'Pec Stretch', line: '1 set', link: null };
    const noop = () => {};
    const actions = new Proxy({}, { get: () => noop }) as unknown as BlockActions;
    const html = renderToStaticMarkup(
      <PhoneExerciseEditor card={card} place={0} count={1} onGo={noop} onClose={noop} units="lb" errors={new Map()} actions={actions} restOff={new Set()} places={[]} sectionTargets={[]} notice={<span>Removed Pick one · Undo</span>} />,
    );
    const at = html.indexOf('Removed Pick one');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(html.indexOf('>Done<'));
    expect(html.lastIndexOf('<dialog', at)).toBeGreaterThan(-1);
    expect(html.indexOf('</dialog>')).toBeGreaterThan(at);
  });
});
