# Coach website light-theme refresh: plan

Design: `docs/superpowers/specs/2026-12-03-coach-light-theme-design.md`.

1. `lib/light-refresh.ts`: `LIGHT_REFRESH_EVERYONE`, `lightRefreshOn()`, the `ct-look` cookie, `LIGHT_REFRESH_CSS`
   (token overrides + `--ctx-*` under `:root[data-look=refresh]` and Light / system-light). Unit tests.
2. `lib/theme.ts`: the default appearance depends on the look cookie (`system` when on, else Dark). Root layout,
   `worker.ts` (`withAppearance`), the shell's saved-appearance effect and Profile use it. Profile's note names the
   default.
3. `LightRefreshSync` in `CoachChrome`: once `internal` is known, sets/clears the attribute and cookie, and moves a
   coach with no saved choice to Match my device (or back to Dark).
4. CSS: `Card` and ~34 module files get `box-shadow: var(--ctx-lift, …)`; popovers/dialogs `--ctx-elevated`; buttons
   (`quiet`/`secondary` white, new `big` variant); inputs white; nav chip, nav bar, tab underline, phone tab bar;
   Training now feature card; Clients count and Food kcal in sans; "Training now" word colour; Live chip.
5. Checks: typecheck, lint, unit, e2e, visual (Dark baselines must not change). Gate-OFF Light compared pixel by
   pixel with main. Screenshots of gate ON Light (1440/1024/390), gate ON Dark and gate OFF Light.
