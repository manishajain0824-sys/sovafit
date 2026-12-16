# Moving the iPhone app to the new Apple team

New: team `2FLKGUL793`, bundle id `app.sovafit.client`, Lock Screen extension `app.sovafit.client.LockCard` (no App Group).
Old: team `88L5M6CC34`, `app.caltracker.client`, stays live until the new app has shipped. The two are different apps to Apple: users
install the new one fresh (new TestFlight link), and push tokens, universal-link claims and the App Store Connect app all start empty.
Android already uses the package `app.sovafit.client` (set at Play build time) and the `caltracker://` scheme do not change. Never put a key, token or `.p8` in a file or a chat.

**Merging this change ends over-the-air updates for the old app:** the new bundle id means OTA updates built from main no longer reach `app.caltracker.client`. Merge only on the day the new build ships.

## What changes where (names only)

| Where | Name | Change |
|---|---|---|
| GitHub (production Environment) | `APPLE_TEAM_ID_NEW` | add, `2FLKGUL793`. The iPhone build and Deploy production read it |
| GitHub (production Environment) | `APPLE_TEAM_ID` | keep the old value until the old app is retired, then delete |
| GitHub (production Environment) | `TESTFLIGHT_BETA_GROUP_ID` | add, the new group's id. Leave it unset for the FIRST build only: App Store Connect cannot create an external group until a build exists, so `testflight-release.mjs` then stops after "What to Test" with a `group: SKIPPED` log line; create the group "Client" with that build, set the secret, and re-run the script locally (re-running the workflow fails on duplicate build number; the script is idempotent) to add the build, submit beta review and raise `ios_latest_build` |
| GitHub (production Environment) | `ASC_API_KEY_P8`, `ASC_API_KEY_ID`, `ASC_ISSUER_ID` | replace with an Admin API key from the new team's App Store Connect |
| Cloudflare Worker (production web) | `APPLE_TEAM_ID`, `APPLE_TEAM_ID_NEW` | set by Deploy production from the two GitHub secrets (nothing by hand) |
| Supabase function secrets (production) | `APNS_TEAM_ID`, `APNS_TOPIC`, `APNS_KEY_ID`, `APNS_KEY_P8` (`APNS_ENV` stays `production`) | see "Push" |
| EAS | none for the bundle id (it comes from `apps/mobile/app.json`). The OTA channel `production` and the runtime fingerprint change, so the new build only gets updates published after it | no setting to change |
| App Store Connect (new team) | app record for `app.sovafit.client`, external group "Client" and its public link | create; its id goes into the `TESTFLIGHT_BETA_GROUP_ID` secret |

## Order

1. In the new team: register the App ID `app.sovafit.client` (Push Notifications, Sign in with Apple, Associated Domains, HealthKit) and the extension id `app.sovafit.client.LockCard`; create the App Store Connect app; create an APNs auth key (**Sandbox & Production**) and an App Store Connect Admin API key.
2. Set the GitHub secrets above. Do not touch `APPLE_TEAM_ID`.
3. Deploy production with this change merged: the association file now lists the old app and, once `APPLE_TEAM_ID_NEW` is set, the new one. Check `https://sovafit.app/.well-known/apple-app-site-association` shows both `88L5M6CC34.app.caltracker.client` and `2FLKGUL793.app.sovafit.client`, then wait for Apple's CDN (up to a day; the app re-checks on install). No gap: the old claim never leaves the file.
4. Push (before the new build reaches users): see below.
5. Ship the new TestFlight build (build number continues from the old app, `buildNumber` in app.json), invite testers to the new link. Right after the first new build is in the group (before telling old-app users to move), point the in-app update link at the new public link; it defaults to the OLD app's link (migration 20261110003000). Run in the production SQL editor (no migration):
   `update public.app_config set ios_update_url = 'https://testflight.apple.com/join/<NEW_CODE>', updated_at = now() where id;`
   Do not raise `ios_min_build` until the old app is retired, or old-app users get forced to a link they cannot use as an update.
6. When the old app is retired: delete the old app's tokens, remove `APPLE_TEAM_ID` (GitHub secret and Worker secret `wrangler secret delete APPLE_TEAM_ID`), switch off the old APNs key in the old team.

## Push (Supabase `APNS_*`)

APNs binds a device token to one bundle id and one team's key. `send-push` holds ONE config (`APNS_*`) and one cached provider token
(`push_sender_state`, a single row, `check (id = 1)`), and it deletes a token when Apple answers `BadDeviceToken` / `DeviceTokenNotForTopic` / `Unregistered`.
So with one config, whichever app is not the configured one has its tokens answered "wrong topic" and deleted: switching the secrets on
their own cuts the other app's push, and a half-way state also deletes tokens.

- Keeping old push until the new app ships: leave all four `APNS_*` as they are until step 5. The new app's tokens appear only after it is installed.
- Switching with no gap for both apps needs `send-push` to choose topic and key per token: a column on the iPhone token table saying which app registered it (the new build writes `new`, existing rows default to `legacy`), a second `APNS_*` set (for example `APNS_NEW_TEAM_ID`, `APNS_NEW_TOPIC`, `APNS_NEW_KEY_ID`, `APNS_NEW_KEY_P8`), and a second provider-token cache row (the `check (id = 1)` above forbids it today, and re-signing every minute makes Apple answer `TooManyProviderTokenUpdates`). That is a migration plus code and is NOT in this PR; it needs the owner's yes.
- Decided (owner): no dual-app push. A short push gap at the switch is accepted. Switch the four `APNS_*` in one `supabase secrets set` call (`APNS_TEAM_ID=2FLKGUL793`, `APNS_TOPIC=app.sovafit.client`, new `APNS_KEY_ID`, `APNS_KEY_P8="$(cat …)"`) the day the new TestFlight build goes to testers, and tell testers to install the new app. Old-app testers get no push from then on and their tokens are deleted on the next send.

Check after switching: `select count(*) from push_outbox where sent_at is null and attempts >= 5;` stays flat, and one real push to a new-app device arrives.

## Done when

New build installs next to nothing from the old team, a real push arrives, an invite link opens the new app, the Lock Screen card starts, and the old app has been retired.
