import type { Page } from '@playwright/test';

/**
 * Tests only: Cloudflare's Turnstile script, answered on this machine. For 40 seconds on 26 Dec 2026 Cloudflare refused
 * the real one to GitHub's runner, and every sign-in test failed with the button still disabled. This stand-in hands the
 * form the answer Cloudflare's own test key gives, and only for that key. The app is unchanged: it loads the same
 * address, keeps its button disabled until an answer comes, and its server still checks that answer with Cloudflare.
 * It takes the real check's space, so the pictures show the real layout: that draws a 65 px frame inside a line of text
 * (72 px on sign-in), and nothing when it only shows itself for a tap ('interaction-only').
 * Copied in apps/admin/e2e/turnstile.ts; keep the two in step.
 */
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js*';

const STAND_IN = `(() => {
  const widgets = new Map();
  let last = 0;
  const answer = (id) => setTimeout(() => {
    const w = widgets.get(id);
    if (w && w.sitekey === '1x00000000000000000000AA') w.callback('XXXX.DUMMY.TOKEN.XXXX');
  }, 50);
  window.turnstile = {
    render: (el, options) => {
      const id = 'stand-in-' + (last += 1);
      const frame = document.createElement('div');
      if (options.appearance !== 'interaction-only') frame.innerHTML = '<span style="display:inline-block;width:100%;height:65px"></span>';
      el.append(frame);
      widgets.set(id, { ...options, frame });
      answer(id);
      return id;
    },
    reset: (id) => answer(id),
    remove: (id) => { widgets.get(id)?.frame.remove(); widgets.delete(id); },
  };
})();`;

/** Call before opening a page with the check. */
export async function standInTurnstile(page: Page): Promise<void> {
  await page.unroute(SCRIPT);
  await page.route(SCRIPT, (route) => route.fulfill({ contentType: 'text/javascript', body: STAND_IN }));
}

/** The real script again. Any route turns the browser's cache off, so a test that goes on elsewhere ends this first. */
export async function endStandIn(page: Page): Promise<void> {
  await page.unroute(SCRIPT);
}

/** The script never arrives (Cloudflare refuses it). Returns how often the page has asked for it so far. */
export async function refuseTurnstile(page: Page): Promise<() => number> {
  let asked = 0;
  await page.route(SCRIPT, (route) => {
    asked += 1;
    return route.abort('blockedbyresponse');
  });
  return () => asked;
}
