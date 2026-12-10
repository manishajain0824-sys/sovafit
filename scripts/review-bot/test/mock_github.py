#!/usr/bin/env python3
"""Local mock of the GitHub API pieces the review bot uses. Test-only. Usage: mock_github.py <fixture_dir> <pubkey.pem>
Writes its port to <fixture_dir>/port. Fixtures (JSON/files in fixture_dir):
  pr-<n>.json   {"state","base","head_repo","heads":[sha,...] (served in order, last repeats),"title","body","author"}
  diff-<n>.txt, tar-<sha>.tgz, reviewer.md, comments-<n>.json (pre-existing comments)
  cmp-<sha>.txt compare diff for head <sha> (compare/<base>...<sha>); pulls/N diff Accept serves a WRONG diff on purpose
  redirect_tar  if present: tarball answers 302 to http://localhost:<port>/dl/<sha> (different host name); /dl logs seen auth to dl-auth.log
  check-<sha>.json {"status","conclusion"} for the `check` run (absent = none); checks_forbidden -> 403 on check-runs
  fail_post     if present: first POST fails with 500 and the file is removed
Records: posts.jsonl (accepted comments), requests.log (method path, never auth), tokens.txt (issued tokens)."""
import base64, json, os, subprocess, sys, tempfile, threading, secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FIX, PUB = sys.argv[1], sys.argv[2]
LOCK = threading.Lock()
SEQ = {}
BOT = {"id": 424242, "type": "Bot", "login": "sovafit-reviewer[bot]"}
TOKENS = set()

def jwt_ok(tok):
    try:
        h, p, s = tok.split(".")
        sig = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
        with tempfile.NamedTemporaryFile() as f:
            f.write(sig); f.flush()
            r = subprocess.run(["openssl", "dgst", "-sha256", "-verify", PUB, "-signature", f.name],
                               input=(h + "." + p).encode(), capture_output=True)
        return r.returncode == 0
    except Exception:
        return False

def load(name, default=None):
    try:
        with open(os.path.join(FIX, name)) as f:
            return json.load(f)
    except FileNotFoundError:
        return default

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body=b"", ctype="application/json"):
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def auth(self):
        a = self.headers.get("Authorization", "")
        return a[7:] if a.startswith("Bearer ") else ""
    def record(self):
        with LOCK, open(os.path.join(FIX, "requests.log"), "a") as f: f.write(f"{self.command} {self.path}\n")
    def do_POST(self):
        self.record()
        n = int(self.headers.get("Content-Length") or 0); data = self.rfile.read(n) if n else b""
        t = self.auth()
        if self.path.startswith("/app/installations/"):
            if not jwt_ok(t): return self.send(401, {"message": "bad jwt"})
            with LOCK, open(os.path.join(FIX, "token-bodies.log"), "a") as f: f.write(data.decode() + "\n")
            try: perms = json.loads(data.decode() or "{}").get("permissions")
            except ValueError: perms = None
            # the installation grants exactly this set; any extra or missing permission is a 422, like GitHub
            if perms != {"issues": "read", "contents": "read", "pull_requests": "write", "checks": "read"}:
                return self.send(422, {"message": "permissions mismatch"})
            tok = "ghs_MOCK" + secrets.token_hex(12)
            with LOCK:
                TOKENS.add(tok)
                with open(os.path.join(FIX, "tokens.txt"), "a") as f: f.write(tok + "\n")
            return self.send(201, {"token": tok})
        if t not in TOKENS: return self.send(401, {"message": "bad token"})
        parts = self.path.split("/")  # /repos/o/r/issues/N/comments
        if len(parts) >= 7 and parts[4] == "issues" and parts[6] == "comments":
            ff = os.path.join(FIX, "fail_post")
            with LOCK:
                if os.path.exists(ff):
                    os.remove(ff); return self.send(500, {"message": "boom"})
                body = json.loads(data)["body"]
                with open(os.path.join(FIX, "posts.jsonl"), "a") as f:
                    f.write(json.dumps({"pr": int(parts[5]), "body": body}) + "\n")
            return self.send(201, {"id": 1, "user": BOT, "body": body})
        self.send(404, {"message": "nf"})
    def do_DELETE(self):
        self.record(); t = self.auth()
        if self.path == "/installation/token" and t in TOKENS:
            with LOCK: TOKENS.discard(t)
            return self.send(204, b"")
        self.send(401, {"message": "bad token"})
    def do_GET(self):
        if self.path.startswith("/dl/"):
            self.record()
            with LOCK, open(os.path.join(FIX, "dl-auth.log"), "a") as f: f.write("Host=%s Authorization=%s\n" % (self.headers.get("Host"), self.headers.get("Authorization", "")))
            with open(os.path.join(FIX, f"tar-{self.path[4:]}.tgz"), "rb") as f: return self.send(200, f.read(), "application/x-gzip")
        self.record()
        if self.auth() not in TOKENS: return self.send(401, {"message": "bad token"})
        path = self.path.split("?")[0]; parts = path.split("/")
        if len(parts) == 5 and parts[4] == "pulls":  # list open PRs (autotrigger); draft/head from pr-<n>.json
            out = []
            for fn in sorted(os.listdir(FIX)):
                if fn.startswith("pr-") and fn.endswith(".json"):
                    pr = load(fn)
                    if pr.get("state", "open") != "open": continue
                    out.append({"number": int(fn[3:-5]), "state": "open", "draft": bool(pr.get("draft", False)),
                        "base": {"ref": pr.get("base", "main")},
                        "head": {"sha": pr["heads"][0], "repo": {"full_name": pr.get("head_repo", "acme/app")}}})
            return self.send(200, out)
        if len(parts) == 7 and parts[4] == "commits" and parts[6] == "check-runs":  # fixtures: check-<sha>.json = conclusion string; checks_forbidden = 403
            if os.path.exists(os.path.join(FIX, "checks_forbidden")): return self.send(403, {"message": "Resource not accessible by integration"})
            c = load(f"check-{parts[5]}.json")
            if c is None: return self.send(200, {"total_count": 0, "check_runs": []})
            runs = c if isinstance(c, list) else [c]   # a list = several runs (ids ascending unless given); "app" defaults to github-actions, "name" to check
            return self.send(200, {"total_count": len(runs), "check_runs": [{"id": r.get("id", i + 1), "name": r.get("name", "check"), "app": {"slug": r.get("app", "github-actions")},
                "status": r.get("status", "completed"), "conclusion": r.get("conclusion")} for i, r in enumerate(runs)]})
        if len(parts) == 6 and parts[3] == "pulls" or (len(parts) == 6 and parts[4] == "pulls"):
            n = parts[5]; pr = load(f"pr-{n}.json")
            if not pr: return self.send(404, {"message": "nf"})
            if "diff" in self.headers.get("Accept", ""):  # wrong on purpose: the bot must use compare/<base>...<sha>
                return self.send(200, b"diff --git a/README.md b/README.md\n+pulls-endpoint-diff\n", "text/plain")
            with LOCK:
                i = SEQ.get(n, 0); SEQ[n] = i + 1
            heads = pr["heads"]; sha = heads[min(i, len(heads) - 1)]
            return self.send(200, {"number": int(n), "state": pr.get("state", "open"), "title": pr.get("title", "t"),
                "body": pr.get("body", ""), "user": {"login": pr.get("author", "builder")}, "changed_files": 1,
                "base": {"ref": pr.get("base", "main"), "sha": pr.get("base_sha", "b" * 40), "repo": {"full_name": "acme/app"}},
                "head": {"sha": sha, "repo": {"full_name": pr.get("head_repo", "acme/app")}}})
        if "compare" in parts:
            sha = parts[-1].split("...")[-1]
            try:
                with open(os.path.join(FIX, f"cmp-{sha}.txt"), "rb") as f: return self.send(200, f.read(), "text/plain")
            except FileNotFoundError: return self.send(404, {"message": "nf"})
        if "tarball" in parts:
            if os.path.exists(os.path.join(FIX, "redirect_tar")):
                self.send_response(302); self.send_header("Location", f"http://localhost:{srv.server_address[1]}/dl/{parts[-1]}")
                self.send_header("Content-Length", "0"); self.end_headers(); return
            with open(os.path.join(FIX, f"tar-{parts[-1]}.tgz"), "rb") as f: return self.send(200, f.read(), "application/x-gzip")
        if "contents" in parts:
            with open(os.path.join(FIX, "reviewer.md"), "rb") as f: return self.send(200, f.read(), "text/plain")
        if len(parts) >= 7 and parts[4] == "issues" and parts[6] == "comments":
            c = list(load(f"comments-{parts[5]}.json", []))
            q = dict(kv.split("=") for kv in (self.path.split("?") + [""])[1].split("&") if "=" in kv)
            pp = int(q.get("per_page", 30)); pg = int(q.get("page", 1))
            try:
                with open(os.path.join(FIX, "posts.jsonl")) as f:
                    for l in f:
                        j = json.loads(l)
                        if j["pr"] == int(parts[5]): c.append({"user": BOT, "body": j["body"]})
            except FileNotFoundError: pass
            return self.send(200, c[(pg - 1) * pp: pg * pp])
        self.send(404, {"message": "nf"})

srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
with open(os.path.join(FIX, "port"), "w") as f: f.write(str(srv.server_address[1]))
srv.serve_forever()
