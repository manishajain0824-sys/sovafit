#!/usr/bin/env python3 -I
"""Sum Claude Code token usage from local transcripts. Read-only; prints JSON.
Usage: python3 -I token-usage.py [projects_dir]   (default ~/.claude/projects)
Dedupes assistant messages by (message.id, requestId). Days are UTC."""
import json, os, sys, glob, collections
root = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/.claude/projects")
F = ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
seen = set()
rows = []  # (day, hour, model, kind, session, usage tuple)
for p in glob.glob(os.path.join(root, "**", "*.jsonl"), recursive=True):
    sub = "/subagents/" in p
    rel = os.path.relpath(p, root)
    scratch = "rbtest" in rel or "scratchpad" in rel or "scratch-" in rel
    sess = os.path.basename(p)[:8] if not sub else rel.split("/subagents/")[0].split("/")[-1][:8]
    with open(p, errors="ignore") as fh:
        for line in fh:
            if '"usage"' not in line: continue
            try: d = json.loads(line)
            except Exception: continue
            m = d.get("message") or {}
            u = m.get("usage"); ts = d.get("timestamp")
            if not u or not ts or m.get("role") != "assistant": continue
            k = (m.get("id"), d.get("requestId"))
            if k[0] and k in seen: continue
            seen.add(k)
            model = m.get("model") or "?"
            if model.startswith("<"): continue
            rows.append((ts[:10], ts[:13], model, "subagent" if sub else "main", sess, scratch,
                         tuple(u.get(f) or 0 for f in F)))
def period(day):
    return "baseline" if "2026-11-25" <= day <= "2026-12-05" else ("current" if day >= "2026-12-06" else "before")
def fam(m):
    for n in ("opus", "sonnet", "haiku", "fable"):
        if n in m: return n
    return m
out = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0, 0, 0, 0]))
def add(tab, key, u):
    a = out[tab][key]; a[0] += 1
    for i in range(4): a[i + 1] += u[i]
for day, hour, model, kind, sess, scratch, u in rows:
    add("day", day, u); add("model", (period(day), fam(model)), u)
    add("kind", (period(day), kind), u); add("period", period(day), u)
    add("model_kind", (period(day), fam(model), kind), u)
    if scratch: add("scratch", period(day), u)
# concurrency: distinct main sessions with a call in the same UTC hour
hs = collections.defaultdict(set); hsub = collections.defaultdict(set)
for day, hour, model, kind, sess, scratch, u in rows:
    if scratch: continue  # test scratch sessions are not real concurrent work
    (hs if kind == "main" else hsub)[hour].add(sess)
conc = collections.defaultdict(list)
for h, s in hs.items(): conc[period(h[:10])].append(len(s))
print(json.dumps({"tables": {t: {str(k): v for k, v in d.items()} for t, d in out.items()},
  "concurrency_main_sessions_per_hour": {p: {"max": max(v), "mean_active_hours": round(sum(v)/len(v), 2), "hours": len(v)} for p, v in conc.items()},
  "sessions": {p: len({r[4] for r in rows if period(r[0]) == p}) for p in ("baseline", "current")}}, indent=1))
