import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { space } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { CARD_OVERLAP, TODAY_HEADER_ESTIMATE, todayBackdropHeight } from './today-header-layout';

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

describe("Today's header layout (MJ 19 Dec: no empty band between the date and TODAY)", () => {
  it('the header is as tall as its content: no fixed minimum height pushing TODAY down', () => {
    const header = read('today-header.tsx');
    expect(header).not.toMatch(/minHeight/);
    expect(header).toMatch(/onLayout/);
  });

  it('the mountain backdrop follows the measured header, so it never adds height of its own', () => {
    const short = todayBackdropHeight({ topInset: 59, header: 120, gap: space[2.5] });
    const tall = todayBackdropHeight({ topInset: 59, header: 180, gap: space[2.5] });
    expect(short).toBe(59 + space[1] + 120 + space[2.5] + CARD_OVERLAP);
    expect(tall - short).toBe(60);
  });

  it('small phones (no notch) and iPad use the same rule', () => {
    expect(todayBackdropHeight({ topInset: 20, header: 120, gap: space[2.5] })).toBe(20 + space[1] + 120 + space[2.5] + CARD_OVERLAP);
    expect(todayBackdropHeight({ topInset: 24, header: 120, gap: space[2.5] })).toBe(24 + space[1] + 120 + space[2.5] + CARD_OVERLAP);
  });

  it('before the first measurement it uses a content-sized estimate, far below the old 204 pt band', () => {
    expect(TODAY_HEADER_ESTIMATE).toBeLessThan(150);
    expect(todayBackdropHeight({ topInset: 59, header: 0, gap: space[2.5] })).toBe(todayBackdropHeight({ topInset: 59, header: TODAY_HEADER_ESTIMATE, gap: space[2.5] }));
  });
});
