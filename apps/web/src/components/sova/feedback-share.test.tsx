// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAnswerWords } from '@caltracker/shared';
import { Feedback } from './ready-answer';

// "Also share my question" under a thumbs down: offered only once the app knows no switched-off client is involved.
const W = localAnswerWords;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const press = async (label: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === label || x.textContent === label)!;
  await act(async () => {
    b.click();
    await Promise.resolve();
  });
};
const down = async (canShare: (q: string) => Promise<boolean>) => {
  const send = vi.fn().mockResolvedValue(true);
  act(() => root.render(<Feedback kind="ai" question="How is Maya?" send={send} canShare={canShare} />));
  await press(W.notHelpful);
  return send;
};

describe('sharing the question', () => {
  it('is offered when nobody involved switched Sova off', async () => {
    const send = await down(() => Promise.resolve(true));
    expect(host.textContent).toContain(W.feedback.share);
    expect(host.textContent).toContain(W.feedback.notice);
    act(() => host.querySelector('input')!.click());
    await press(W.feedback.send);
    expect(send).toHaveBeenCalledWith({ kind: 'ai', thumb: 'down', reason: null, question: 'How is Maya?' });
  });

  it.each([
    ['somebody did', () => Promise.resolve(false)],
    ['it isn’t known yet', () => new Promise<boolean>(() => undefined)],
    ['it can’t be read', () => Promise.reject(new Error('off'))],
  ])('is not offered when %s; the thumb and reason still go', async (_, canShare) => {
    const send = await down(canShare);
    expect(host.querySelector('input')).toBeNull();
    expect(host.textContent).not.toContain(W.feedback.share);
    expect(host.textContent).toContain(W.feedback.noticeNoShare);
    await press(W.feedback.reasons.wrong_answer);
    await press(W.feedback.send);
    expect(send).toHaveBeenCalledWith({ kind: 'ai', thumb: 'down', reason: 'wrong_answer', question: null });
  });
});
