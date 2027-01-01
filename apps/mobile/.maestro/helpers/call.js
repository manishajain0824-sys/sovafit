/* global http, HELPER_URL, ACTION, EMAIL, NAME, output */
// Calls the local e2e helper bridge (scripts/e2e-helper.ts serve), started by scripts/run-e2e.sh.
// Maestro scripts cannot run shell commands, so the bridge wraps the service-role helpers.
// Inputs (env): ACTION, EMAIL, NAME (invite only), HELPER_URL. Actions:
//   invite | confirm | cleanup | remove   per EMAIL (see scripts/e2e-helper.ts)
//   create-user        a confirmed account for EMAIL (name NAME, password e2e-password-123) with no coach
//   assign             the seed coach assigns a 1-week "E2E Program" (workout "E2E Upper") to EMAIL starting today
//   cleanup-workouts   deletes every "E2E " workout, program and assignment (EMAIL is ignored; pass '-')
//   assign-today       clears EMAIL's logs, then assigns "E2E Log" today: Barbell Squat 3 x 8 @ 60 kg, 90 s rests
//   assign-today-mixed like assign-today, "E2E Mixed": squat W 20 kg x 10 + 2 x 8 @ 60 kg; superset Pullups + Pushups
//                      2 rounds of 8 (rests 0 / 60); Dumbbell Bicep Curl 2 x 12 @ 10 kg, the second with drops 7.5 kg, 5 kg
//   assign-today-sections like assign-today, "E2E Sections": section Upper, an uneven superset Pullups 3 x 8 (rest 0)
//                      + Pushups 2 x 8 (rest 60); section Finisher, pick one of Barbell Squat 2 x 8 @ 60 kg or
//                      Dumbbell Bicep Curl 2 x 12 @ 10 kg
//   assign-today-lock-card like assign-today, "Upper body A" for the lock-screen card: RDL 4 x 45 lb x 10; superset
//                      Dumbbell Bench Press / Seated Cable Rows 3 rounds; Triceps Pushdown + drop; Pushups; Plank 45 s;
//                      Running 1 mi; pick one of Sled Push / Air Bike
//   assign-today-partner like assign-today, "E2E Partner": superset Seated Dumbbell Press (warm-up + 2 sets) / Hammer
//                      Curls (3 sets), then Barbell Squat
//   coach-profile      sets the demo coach's business (EMAIL) and bio (NAME)
//   coach-profile-reset  puts the demo business name back and clears the bio (EMAIL ignored; pass '-')
//   assign-today-mockup like assign-today, "E2E Upper/Core": the simple-logging mock-ups (sections, supersets, a
//                      substitute, drops, a pick-one finisher)
//   log-notes          the workout note of EMAIL's latest log, lines joined with " | " (returned as output.call)
//   community-coach-post / community-buddy-post   the demo coach / a second demo client ("Buddy Demo") posts EMAIL as
//                      the text in the demo community
//   community-cleanup  deletes "E2E " and card posts, reports, blocks and the buddy (EMAIL is ignored; pass '-')
//   cleanup-logs       deletes every workout log of client@demo.local, and the stickers, personal bests and stats
//                      they earned (refuses any other EMAIL)
//   coach-message      the seed coach sends the client NAME as a chat message (client@demo.local only)
//   assert-reply       fails unless the client has sent exactly one message whose text is NAME
//   assert-read        fails unless the client has read every coach message
//   cleanup-messages   deletes the demo client's conversation
//   seed-food-targets  clean food log, then targets 2,000 kcal and 150 g protein for client@demo.local; cleanup-food
//                      deletes the demo client's meals, meal photos and targets
//   seed-coach-meals   the seed coach shares "Protein oats" (450 kcal, 35/52/11 g) with Demo Coaching's clients;
//                      cleanup-coach-meals removes Demo Coaching's shared meals (EMAIL is ignored)
//   seed-filter-meals  seed-coach-meals plus "E2E Plain snack", a shared meal with no numbers
//   seed-scans         two coach scans for client@demo.local (82 kg then 80 kg) and a goal; cleanup-scans deletes both
//   coach-take-over    the seed coach takes over client@demo.local's workout in progress (waits up to 20 s for it)
//   coach-log-set      the coach ticks its second set: 10 reps @ 60 kg (coach_save_workout_log)
//   coach-hand-back    the coach hands it back to the phone
//   coach-idle         backdates the coach's last activity by 21 minutes, so the client may take it back
//   coach-finish       the coach ticks every open set with its planned numbers and finishes the session
//   seed-form          coach "Luca Bravo" (own workspace) sends client "Vera Kim" (EMAIL, made if missing) the ready-made
//                      "Initial client interview"; form-status returns "<status> <progress> <answers>" of her newest
//                      form; cleanup-form deletes the workspace and both accounts
//   seed-rest-day      a rest day for client@demo.local: no logs or "E2E " plans, and "E2E Past Squat" finished 2 days ago
//   log-sets           the done-set count of EMAIL's workout in progress on the server ("none" if there is none),
//                      waiting up to 45 s for NAME (the expected count)
//   consent-switch     join consent on or off (EMAIL = on | off); every flow that turns it on puts it back
//   consent-client     a fresh Demo Coaching client (EMAIL, NAME; password e2e-password-123) who never agreed
//   agreements         "<count> <source> <now|late>" of EMAIL's saved agreements ("0" if none), waiting up to 45 s for
//                      NAME (the expected count)
//   sim-look           the booted simulator's look (EMAIL = light | dark) and text size (NAME, iOS name; default large)
//   net-down / net-up  closes / reopens the app's relay to local Supabase (offline test; needs scripts/mobile-e2e.sh)
//   net-hold           online, but the app's new messages and meals are cut off until net-up
//   join-late          online, but the answer to a join reaches the app 8 s late, until net-up
//   sent               "<n> messages, <n> meals, <n> workouts, <n> sets" the server has from EMAIL, waiting up to 45 s for NAME
//   sim-push           delivers a coach-message push (EMAIL = its text) to the booted simulator (xcrun simctl push)
var url = HELPER_URL + '/' + ACTION + '?email=' + encodeURIComponent(EMAIL);
if (typeof NAME !== 'undefined') url += '&name=' + encodeURIComponent(NAME);
var res = http.get(url);
if (!res.ok) throw new Error(ACTION + ' failed: ' + res.status + ' ' + res.body);
output.call = res.body;
