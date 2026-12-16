# Mobile request guard: staging gate (manual, before the group chat OTA)

Covers incident 15 Dec 2026 (limiter #483, backoff #486, breaker/queue/auth lane/build id). Staging only. Save all evidence
under `~/sovafit-ops/incidents/data/`.

## Setup
- Staging OTA build with the guard installed, signed in as a test client. Note the OTA id shown in Settings or Sentry
  tags (`ota_runtime_version`); the same id appears in edge logs as `x-client-info: ... caltracker-ota/<update id>`.
- Supabase staging dashboard: Edge logs (API gateway), filter on the test user's IP and that `x-client-info`.

## 1. Relaunch, 10 cycles in 60 s
Force-quit and reopen the app 10 times in 60 s (simulator: `xcrun simctl terminate booted <bundle id>` then
`xcrun simctl launch booted <bundle id>`, every 6 s). Pass when the edge logs for the build id show:
zero 504 / PGRST003, never more than 5 requests in flight per launch, no `X-Retry-Count` burst, a cold open of about
55 requests or fewer.

## 2. One forced timeout
Throttle the network (Network Link Conditioner "100% loss" for 25 s) while opening Today. Pass when the edge log shows
exactly one request per GET (the 20 s abort is not retried) and the screen shows its saved copy + Offline pill.

## 3. Hermes AbortError device check
On a real device (or simulator on Hermes), after step 2: confirm no GET appears 2-4 times with `X-Retry-Count`.
postgrest-js 2.119.2 `fetchWithRetry` skips a retry only for `name === 'AbortError'` or `code === 'ABORT_ERR'`. The
guard throws its own error with `code: 'ABORT_ERR'` on a timeout (unit-tested with a fake Hermes-shaped error named
"Error"), so this should hold whatever name Hermes uses; the device check confirms it.

## 4. Breaker
With the staging API forced to 504 (pause the project or block the host in the Network Link Conditioner), open Today
repeatedly. Pass when after 3 failures within 30 s no further read requests leave the phone for about 30 s (edge log),
the Offline pill shows, then ONE probe read appears, and a second hold is about 60 s. Restore the API: the next read
closes the breaker and screens refresh.

## 5. Writes not starved
During a cold open, save a workout and send a message. Both succeed while the reads are still loading.

## 6. Token refresh
Stay in the foreground 65+ minutes (or shorten the JWT expiry on staging to 2 minutes). The refresh at `/auth/v1/token`
succeeds and the session stays signed in even while a cold open is loading.

## 7. Background
Open a heavy screen, send the app to the background within a second: the edge log shows no further reads from that
launch after the background event except those already in flight.
