# Coach website dark-theme refresh: plan

Design: `docs/superpowers/specs/2026-12-03-coach-dark-theme-design.md`.

1. `lib/dark-refresh.ts`: dark token overrides + `--ctx-*` values, `darkRefreshCss()` under
   `:root[data-look=refresh]` and Dark / system-dark. Sidebar colour and edge as two constants. Unit tests.
2. `app/layout.tsx` appends it after the light refresh CSS; `lib/theme.ts` gives the refreshed page colour as the dark
   browser-bar colour while the look is on.
3. CSS: sidebar and phone tab bar hooks, selected nav label/bar; button secondary edge, pressed/disabled (gate-scoped);
   Home Today list elevated, filters muted/tint; selected states across ~30 modules read `--ctx-selected-*`; outlined
   controls `--ctx-control-*`; stripes (list rows, exercise list, Library sub-menu) become tint + hairline; switches
   button copper; assessment photo dimmed; Clients count in sans.
4. Checks: typecheck, lint, unit, e2e, visual (gate-off baselines unchanged). Pixel-diff gate-OFF Dark Home and gate-ON
   Light Home against an origin/main build. Screenshots gate-ON Dark at 1440/1024/390.
