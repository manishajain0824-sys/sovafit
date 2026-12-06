# Coach website: light-theme refresh (design note)

Approved mockup: `sovafit-ops/mockups/coach-light-theme` (3 Dec 2026). Sister change for the client app: PR #176
(`feat/client-light-theme`); same palette, but this change does not depend on it.

## What changes (Light only, behind a switch)

- Palette: page `#F1E7DC`, card `#FFFCF7`, fill `#F3E8DC`, secondary text `#71665D`, divider `#E5D7C9`, selected
  `#191A19`. Orange is split: bright `#D96828` for fills only (bars, dots, outlines, chart lines, the selected nav icon,
  one big button per page); burnt `#A84920` for orange words, 16 px buttons, badges, the nav bar and tab underline.
- New roles: elevated `#FFFFFF` (popovers, dialogs, the client Today card, inputs, secondary buttons, the selected nav
  chip) and feature `#191A19` (Training now, the Home photo card).
- Cards lift: a 1 px divider ring plus a soft two-layer brown shadow (shared `Card` and the hand-made cards).
- Buttons: `primary` becomes burnt orange (white label 5.8 : 1). A new `big` button: bright orange, 19 px bold label
  (3.5 : 1, allowed only for large bold text), once per page (Start assessment, + Invite client, Log session,
  + Exercise, + Log metric). `quiet` and `secondary` buttons become white pills with the 4.2 : 1 outline.
- Big numbers use Bricolage 700 instead of Playfair (stat tiles, metric values, the Clients count, Food kcal).
- "Training now" on Clients: burnt orange instead of the error red. "Done" stays green. The Live chip text `#9E431C`.
- Phone tab bar on the card colour.

Dark is unchanged for everybody.

## Switch (internal accounts first)

`LIGHT_REFRESH_EVERYONE = false` in `apps/web/src/lib/light-refresh.ts`. On for internal accounts: the same answer the
site already has (server layout: `ANALYTICS_INTERNAL_EMAILS`; shell pages: `public.analytics_internal()`), no new
query. When on:

1. `<html data-look="refresh">`; the refresh CSS only applies under that attribute AND Light (`data-theme="light"`, or
   `"system"` with a light device). Off = the site exactly as before.
2. A coach who never picked an appearance gets Match my device instead of Dark. An explicit Light/Dark is kept.

No extra server work: the browser remembers the answer in a `ct-look=refresh` cookie, and the server (root layout) and
`worker.ts` (shell pages) read it next to the `ct-theme` cookie they already read, so the first paint is right from
the second visit on. On the first visit the look switches once when the answer arrives. The cookie is only a
paint hint: the browser removes it (and the attribute) as soon as the real answer says no. Anyone setting it by hand
only changes their own colours.

## How the CSS stays identical when off

All refresh values are CSS variables defined ONLY under the refresh selector (`--ct-*` token overrides plus new
`--ctx-*` variables). Every hand-made spot uses `var(--ctx-name, <today's value>)`, so with the switch off (or in Dark)
the fallback is today's exact value. Shared token values in `packages/design-tokens` (read by the client app) do not
change. The admin site has no Appearance switch and no internal check; it stays as it is.
