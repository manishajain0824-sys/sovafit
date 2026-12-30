import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buttonPair } from './button-pair';

const workouts = readFileSync(path.join(__dirname, '../../app/(app)/(tabs)/workouts.tsx'), 'utf8');
const added = readFileSync(path.join(__dirname, '../added-workout-card.tsx'), 'utf8');

describe('buttonPair: a main button and a smaller one', () => {
  it('goes to a second line when the words do not fit, by their real width', () => {
    expect(buttonPair.row.flexWrap).toBe('wrap');
    expect(buttonPair.main.flexBasis).toBe('auto');
    expect(buttonPair.second.flexBasis).toBe('auto');
  });

  it('fills the line with either button when it stands alone', () => {
    expect(buttonPair.main.flexGrow).toBeGreaterThan(0);
    expect(buttonPair.second.flexGrow).toBeGreaterThan(0);
  });

  it('on one line, leaves the second button as wide as its words (under 0.01 pt of 1000 spare)', () => {
    const { main, second } = buttonPair;
    expect((1000 * second.flexGrow) / (main.flexGrow + second.flexGrow)).toBeLessThan(0.01 + 1e-6);
  });

  it('both rows with Preview on the Workouts cards use it (Start / Continue / Resume, and View summary)', () => {
    expect(workouts.match(/buttonPair\.row/g)).toHaveLength(2);
    expect(workouts.match(/buttonPair\.main/g)).toHaveLength(2);
    expect(workouts.match(/buttonPair\.second/g)).toHaveLength(2);
  });

  it("the client's own added workout uses it for Start workout and Preview too", () => {
    expect(added.match(/buttonPair\.row/g)).toHaveLength(1);
    expect(added.match(/buttonPair\.main/g)).toHaveLength(1);
    expect(added.match(/buttonPair\.second/g)).toHaveLength(1);
  });
});
