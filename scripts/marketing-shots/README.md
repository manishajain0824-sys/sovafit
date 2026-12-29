# Marketing shots (coach website)

Re-makes the coach-website pictures the marketing site shows (bodymap, builder, clients and intake since #864; the crops
of the others stay in `capture.ts`, in its `NOT_SHOWN` list, and are not written), `apps/web/public/site/home/cw-*.webp` (Light `name.webp`,
Dark `name-dark.webp`, `-phone` crops), from the real coach website on made-up demo data. Local only: `seed.ts` and `capture.ts` first call `assertLocalOnly`, which throws unless the Supabase URL and the app URL are
127.0.0.1 or localhost (they delete workspaces and users by name). No staging, no production, no keys. File names and pixel sizes are fixed, so page code, alt text and `shot.tsx` stay untouched.

## Re-make them

```bash
pnpm db:start && pnpm --filter web env:local
# in apps/web:
MARKETING_DEV_HOST=127.0.0.1 pnpm exec next dev -p 3360 &
# in scripts/ (on a Mac, under the shared locks):
lockf -k /tmp/sovafit-heavy.lock lockf -k /tmp/sovafit-localdb.lock pnpm exec tsx marketing-shots/capture.ts
```

`capture.ts [outDir]` (default `apps/web/public/site/home`; `E2E_WEB_PORT` = the dev server's port, default 3360):
1. `seed.ts` deletes and re-creates two demo workspaces (`@marketing.test` accounts): coach Luca Bianchi with clients
   Maya Reyes, Cora Lane, Leo Park (builder, Clients list) and coach Nora Quinn with client Dana Brooks (assessment,
   strength, weight, intake). Coaches see pounds.
2. `flow.ts` runs Dana's Initial assessment in the browser exactly as a coach would (overhead squat, confirm every
   muscle, pick exercises, finish; then two pain flags), so the score (87, Great), muscles and correctives are real output.
3. Playwright takes each crop in Light and Dark (cookie `ct-theme`) at 2x and `sharp` resizes it to the exact size, WebP quality 82.

The crops are css-pixel clips anchored on card headings, so a layout change in the app can shift them: check the contact sheet.

## Known differences from the 8 Dec set
- Dates follow the page copy: Initial 30 Nov 2026 (Retest 1 due 28 Dec), flags since 30 Nov, Dana's weight a year of history ending at 178.5 lb.
- Initial shows "18 Dec - score 87" without the "Done in person" tag; Clients has no "New value" chip or "Training now" note.
- Dark keeps the app's own accent colour.
