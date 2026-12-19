# Pure analysis: input = JSON array of PR objects (see batch-plan.sh), output = report text. No I/O, no writes.
def risk_reasons:
  . as $p
  | [ (if any(.paths[]; test("^supabase/migrations/")) then "migration" else empty end),
    # Sign-in paths, not workout "sessions" (session-logger, coach-session, past-sessions are logging): (auth) routes,
    # auth-*, login/signup, password, OTP, recovery and MFA, middleware, the phone's auth session.tsx, session cookies.
    (if any(.paths[]; test("(^|[/(_.-])auth|login|sign-?up|password|(^|[/_.-])otp([/_.-]|$)|recovery|authenticator|mfa|(^|/)middleware\\.ts$|(^|/)session\\.tsx?$|session-cookies";"i")) then "auth" else empty end),
    (if any(.paths[]; test("billing|razorpay|payment|subscription";"i")) then "billing" else empty end),
    (if any(.paths[]; test("^\\.github/|^supabase/functions/|^scripts/review-bot/|/security|^\\.claude/")) or .scope == "security" then "security" else empty end),
    (if (.labels|any(.==("hold","owner-decision","needs-owner","waiting-owner"))) or .isDraft then "owner-waiting" else empty end) ]
  # Whatever the review gate calls risky ($risky = RISKY_RE from review-record-eval.sh, passed by batch-plan.sh) is
  # risky here too, named "gate" when no reason above matched.
  | if length == 0 and any($p.paths[]; test($risky; "i")) then ["gate"] else . end;
def rec_line($h): [.comments[]?.body|split("\n")[0]|select(startswith("Review-Record: sha="+$h+" "))]|last // "";
def prep:
  . as $p
  | ($p.checks // []) as $c
  | ([$c[]|select(.name!="review-record")]) as $req
  | (rec_line($p.headRefOid)) as $rec
  | { number, title, state, isDraft: (.isDraft//false), base: .baseRefName, head: .headRefOid, labels: [.labels[]?|if type=="object" then .name else . end],
      paths: [.files[]?.path],
      migs: [.files[]?.path|select(test("^supabase/migrations/"))|split("/")|last],
      failing: [$req[]|select(.bucket=="fail")|.name], pending: ([$req[]|select(.bucket=="pending")]|length),
      cancelled: [$req[]|select(.bucket=="cancel")|.name],
      nchecks: ($req|length),
      rec: $rec,
      verdict: ($rec|capture(" verdict=(?<v>[a-z-]+)$").v? // ""),
      scope: ($rec|capture(" scope=(?<s>[a-z]+) ").s? // ""),
      rcheck: ([$c[]|select(.name=="review-record")|.bucket]|first // "none") }
  | .risks = risk_reasons
  | .why = ( [ (if .state!="OPEN" then "not open" else empty end),
               (if .base!="main" then "base is \(.base), not main" else empty end),
               (if (.failing|length)>0 then "CI failing: \(.failing|join(","))" else empty end),
               (if (.cancelled|length)>0 then "CI cancelled: \(.cancelled|join(","))" else empty end),
               (if .pending>0 or .nchecks==0 then "CI not finished" else empty end),
               (if .rec=="" then "no Review-Record on current head"
                elif .verdict!="approve" then "record verdict is \(.verdict)" else empty end),
               (if .rec!="" and .rcheck!="pass" then "review-record check is \(.rcheck)" else empty end),
               (if (.labels|any(.=="hold")) then "labelled hold" else empty end) ] )
  | .ready = ((.why|length)==0)
  | .risky = ((.risks|length)>0)
  # a PR whose risk is security needs a full/security-scope record, not a scoped one
  | if .ready and (.risks|index("security")) and (.scope=="scoped") then .ready=false | .why += ["security paths need scope=full|security, record is scoped"]
    # Same rule as the gate (rule 2): any RISKY_RE path needs a full or security record.
    elif .ready and any(.paths[]; test($risky; "i")) and (.scope=="scoped") then .ready=false | .why += ["risky paths need scope=full|security, record is scoped"]
    else . end;

def overlap($a;$b): ($a.paths - ($a.paths - $b.paths));
def lbl: "#\(.number)";

[ .[] | prep ] as $all
| ($all|map(select(.ready))) as $ready
| ($all|map(select(.ready|not))) as $notready
| ($ready|map(select(.risky|not))) as $safe
| ($ready|map(select(.risky))) as $risky
# order: non-risky by timestamp of first migration, then fewer files first; risky alone, after the batch
| ($safe|sort_by([(.migs|sort|first // "~"), (.paths|length), .number])) as $safe_o
| ($risky|sort_by([(.migs|sort|first // "~"), (.paths|length), .number])) as $risky_o
| ($safe_o + $risky_o) as $order
| ( [ $all[] | .number as $n | .migs[] | {mig:., n:$n} ] | group_by(.mig) | map(select((map(.n)|unique|length)>1)) ) as $dupmig
| ( [ range(0;$all|length) as $i | range($i+1;$all|length) as $j
      | overlap($all[$i];$all[$j]) as $o | select(($o|length)>0)
      | {a:$all[$i].number, b:$all[$j].number, files:$o} ] ) as $ov
| ( [ $all[].migs[] ] | map(.[0:14]) | group_by(.) | map(select(length>1)) ) as $dupts
| if ($ARGS.named.mode // "") == "batch" then ($safe_o[] | "\(.number) \(.head)")   # machine output for build-batch.sh: ready, non-risky PRs in planner order
  else (
  "DRY RUN. Nothing was merged, posted or changed.",
  "",
  "READY (\($ready|length)): " + ($ready|map("\(lbl)\(if .risky then " [RISKY: "+(.risks|join(","))+"]" else "" end)")|join(", ")|if .=="" then "none" else . end),
  "NOT READY (\($notready|length)):",
  ($notready[]|"  \(lbl) \(.title|.[0:60]): \(.why|join("; "))\(if .risky then " [RISKY: "+(.risks|join(","))+"]" else "" end)"),
  "",
  "FILE OVERLAP:",
  (if ($ov|length)==0 then "  none" else $ov[]|"  #\(.a) and #\(.b): \(.files|length) shared: \(.files[0:5]|join(", "))\(if (.files|length)>5 then ", ..." else "" end)" end),
  (if ($dupmig|length)>0 then "  MIGRATION CLASH: same file in several PRs: " + ($dupmig|map(.[0].mig)|join(", ")) else empty end),
  (if ($dupts|length)>0 then "  MIGRATION TIMESTAMP CLASH: " + ($dupts|map(.[0][0:14])|join(", ")) else empty end),
  "",
  "RECOMMENDED MERGE ORDER:",
  (if ($order|length)==0 then "  (nothing ready)" else ($order|to_entries[]|"  \(.key+1). \(.value|lbl) \(.value.title|.[0:60])") end),
  "",
  "BATCH GROUPS (one batch PR + one release each):",
  (if ($safe_o|length)>0 then "  Batch A (ship together): " + ($safe_o|map(lbl)|join(" ")) else "  Batch A: none" end),
  ($risky_o|to_entries[]|"  Alone \(.key+1): \(.value|lbl) (\(.value.risks|join(",")))"),
  "",
  "REBASE / CI RE-RUN IMPACT (when a PR merges, these ready PRs must be brought up to date and re-run CI because they touch the same files):",
  ( [ $order | to_entries[] | .key as $k | .value as $m
      | [ $order[$k+1:][] | select((overlap($m;.)|length)>0) | lbl ] as $hit
      | select(($hit|length)>0) | "  merging \($m|lbl) forces: \($hit|join(" "))" ] as $lines
    | if ($lines|length)==0 then "  none from file overlap" else $lines[] end ),
  "  Also: if the ruleset requires up-to-date branches, every merge to main makes all other open PRs behind and re-runs their CI. Batching into one PR avoids that.",
  "",
  "A stale record (head moved) or a new push to a ready PR makes it not ready: re-run this after any push."
) end
