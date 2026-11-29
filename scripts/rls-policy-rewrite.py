"""Generator for the ALTER POLICY section of supabase/migrations/20261130010000_rls_helpers_once_per_query.sql.

Rewrites per-row RLS helper calls (is_coach_of, is_client_in, is_member_of, can_view_community, has_blocked,
can_read_profile, can_see_person, can_read_conversation, is_coach_anywhere) into once-per-statement set checks
against the my_* / *_people helpers. Only PERMISSIVE policies are touched; RESTRICTIVE ones (coach_two_step) are
left exactly as they are. It refuses to rewrite a helper that sits under NOT (false -> NULL would matter there).

Kept for review and for re-running after a rebase. Usage, against a local DB *without* the migration applied:

  PGOPTIONS="-c search_path=" psql "$LOCAL_DB_URL" -Atc "select json_agg(json_build_object('s', schemaname,
    't', tablename, 'p', policyname, 'perm', permissive, 'cmd', cmd, 'q', qual, 'c', with_check)
    order by schemaname, tablename, policyname) from pg_policies where schemaname in ('public', 'storage')" > pol.json
  python3 scripts/rls-policy-rewrite.py pol.json alter.sql changes.txt

(The empty search_path makes Postgres print every name schema-qualified.) New policies should use the set helpers
directly; see the migration header.
"""
import json, re, sys

src = sys.argv[1]
pols = json.load(open(src))

COACH = "((SELECT public.my_coach_workspaces())::uuid[])"
CLIENT = "((SELECT public.my_client_workspaces())::uuid[])"
MEMBER = "((SELECT public.my_workspaces())::uuid[])"
COMM = "((SELECT public.my_viewable_communities())::uuid[])"
PEOPLE_READ = "((SELECT public.readable_people())::uuid[])"
PEOPLE_SEE = "((SELECT public.visible_people())::uuid[])"
CONV = "((SELECT public.my_readable_conversations())::uuid[])"
BLOCKED = "((SELECT public.my_blocked_people())::uuid[])"
ME = "( SELECT auth.uid() AS uid)"


def find_calls(text, name):
    """Yield (start, end, args) for each unqualified call name(...) with balanced parens."""
    out = []
    for m in re.finditer(r"(?<![\w.])(?:public\.)?" + re.escape(name) + r"\(", text):
        i = m.end()
        depth = 1
        args, cur = [], ""
        while depth:
            ch = text[i]
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    break
            if ch == "," and depth == 1:
                args.append(cur.strip())
                cur = ""
            else:
                cur += ch
            i += 1
        args.append(cur.strip())
        out.append((m.start(), i + 1, args))
    return out


def sub_calls(text, name, fn):
    calls = find_calls(text, name)
    for s, e, args in reversed(calls):
        text = text[:s] + fn(args) + text[e:]
    return text


def rewrite(expr, stats):
    if expr is None:
        return None
    t = expr
    # 1. A client reading their own row: client_id = me in the same AND chain makes is_client_in(ws, client_id)
    #    "is ws one of my client workspaces".
    pat = re.compile(
        r"(\((client_id|user_id) = " + re.escape(ME) + r"\) AND (?:\((?:[^()]|\([^()]*\))*\) AND )*)"
        r"(?:public\.)?is_client_in\(workspace_id, \2\)")
    t, n = pat.subn(lambda m: m.group(1) + "(workspace_id = ANY " + CLIENT + ")", t)
    stats["is_client_in(own row)"] += n
    # 2. is_client_in(ws, me)
    t, n = re.subn(r"(?<![\w.])(?:public\.)?is_client_in\(workspace_id, " + re.escape(ME) + r"\)",
                   "(workspace_id = ANY " + CLIENT + ")", t)
    stats["is_client_in(ws, me)"] += n

    # 3. Any other is_client_in(W, C): exact expansion (W, C as written). The coach branch keeps the original
    #    function for the "C is a client of W" probe, but only runs it for rows of a workspace the caller coaches.
    def gen_client(a):
        stats["is_client_in(general)"] += 1
        w, c = a
        return (f"((({c} = {ME}) AND ({w} = ANY {CLIENT})) OR (({w} = ANY {COACH}) AND "
                f"public.is_client_in({w}, {c})))")
    t = sub_calls(t, "is_client_in", gen_client)

    def simple(name, arr):
        def f(a):
            stats[name] += 1
            (x,) = a
            return f"({x} = ANY {arr})"
        return f
    t = sub_calls(t, "is_coach_of", simple("is_coach_of", COACH))
    t = sub_calls(t, "is_member_of", simple("is_member_of", MEMBER))
    t = sub_calls(t, "can_view_community", simple("can_view_community", COMM))
    t = sub_calls(t, "can_read_profile", simple("can_read_profile", PEOPLE_READ))
    t = sub_calls(t, "can_see_person", simple("can_see_person", PEOPLE_SEE))
    t = sub_calls(t, "can_read_conversation", simple("can_read_conversation", CONV))

    # NOT has_blocked(W, U): the caller blocked U somewhere at all? Only then ask the exact (workspace) question.
    def gen_blocked(a):
        stats["has_blocked"] += 1
        w, u = a
        return f"(({u} = ANY {BLOCKED}) AND public.has_blocked({w}, {u}))"
    t = sub_calls(t, "has_blocked", gen_blocked)

    t, n = re.subn(r"(?<![\w.])(?:public\.)?is_coach_anywhere\(\)", "(SELECT public.is_coach_anywhere())", t)
    stats["is_coach_anywhere"] += n
    return t


def neg_contexts(expr):
    """Return helper names that appear inside a NOT (...) group (unsafe to turn false into NULL there)."""
    bad = []
    for m in re.finditer(r"NOT ", expr):
        i = m.end()
        if expr[i] == "(":
            depth, j = 0, i
            while True:
                if expr[j] == "(":
                    depth += 1
                elif expr[j] == ")":
                    depth -= 1
                    if depth == 0:
                        break
                j += 1
            inner = expr[i:j + 1]
        else:
            mm = re.match(r"[\w.]+\((?:[^()]|\([^()]*\))*\)", expr[i:])
            if not mm:
                continue
            inner = mm.group(0)
        for h in ["is_coach_of", "is_client_in", "is_member_of", "can_view_community", "can_read_profile",
                  "can_see_person", "can_read_conversation", "is_coach_anywhere"]:
            if re.search(r"(?<![\w.])(?:public\.)?" + h + r"\(", inner):
                bad.append(h)
    return bad


from collections import Counter
stats = Counter()
out, changes = [], []
for p in pols:
    if p["perm"] != "PERMISSIVE":
        continue
    for k in ("q", "c"):
        if p[k] and neg_contexts(p[k]):
            sys.exit(f"helper under NOT in {p['t']}.{p['p']}: {neg_contexts(p[k])}")
    q2, c2 = rewrite(p["q"], stats), rewrite(p["c"], stats)
    if q2 == p["q"] and c2 == p["c"]:
        continue
    parts = []
    if q2 != p["q"]:
        parts.append(f"  using ({q2})")
    if c2 != p["c"]:
        parts.append(f"  with check ({c2})")
    tbl = f"{p['s']}.{p['t']}"
    out.append(f"alter policy {p['p']} on {tbl}\n" + "\n".join(parts) + ";")
    changes.append(f"{tbl} {p['p']} ({p['cmd']})")

open(sys.argv[2], "w").write("\n\n".join(out) + "\n")
open(sys.argv[3], "w").write("\n".join(changes) + "\n")
print(len(out), "policies", dict(stats), file=sys.stderr)
