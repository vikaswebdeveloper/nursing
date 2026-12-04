from datetime import datetime, timedelta, timezone

from app import maintenance, triage, blast_radius, severity
from app.database import SessionLocal
from app.models import MaintenanceTarget, User, ActivityEvent
from sqlalchemy import select

from .conftest import login, make_user


# ---------- auth ----------
def test_login_wrong_password_and_unknown_email_look_the_same(client, admin):
    a = client.post("/auth/login", json={"email": "admin@example.com", "password": "nope-nope-1"})
    b = client.post("/auth/login", json={"email": "ghost@example.com", "password": "nope-nope-1"})
    assert a.status_code == b.status_code == 401 and a.json() == b.json()


def test_lockout_after_five_wrong_passwords(client, admin):
    for _ in range(5):
        client.post("/auth/login", json={"email": "admin@example.com", "password": "bad-password-1"})
    r = client.post("/auth/login", json={"email": "admin@example.com", "password": "correct-horse-1"})
    assert r.status_code == 429 and "locked" in r.json()["detail"]


def test_one_session_per_account(client, admin):
    assert client.get("/auth/me", headers=admin).status_code == 200
    login(client, "admin@example.com")  # a second login ends the first session
    assert client.get("/auth/me", headers=admin).status_code == 401


def test_every_route_needs_a_login_except_health_and_login(client):
    assert client.get("/health").status_code == 200
    for path in ["/auth/me", "/users", "/repos", "/scans", "/reviews", "/maintenance", "/usage", "/activity",
                 "/submissions", "/notifications", "/settings/github", "/events"]:
        assert client.get(path).status_code == 401, path


def test_user_cannot_use_admin_routes(client, user):
    for method, path in [("get", "/users"), ("get", "/maintenance"), ("get", "/usage"), ("get", "/activity"),
                         ("get", "/settings/github"), ("get", "/submissions"), ("post", "/repos")]:
        r = getattr(client, method)(path, headers=user, **({"json": {"url": "https://github.com/a/b"}} if method == "post" else {}))
        assert r.status_code == 403, path


def test_health_never_names_the_ai_engine(client):
    body = client.get("/health").json()
    assert set(body) == {"status", "demo_mode", "sandbox"}


def test_password_rules(client, admin):
    r = client.post("/users", json={"email": "n@example.com", "full_name": "N", "password": "aaaaaaaa"}, headers=admin)
    assert r.status_code == 400
    r = client.post("/users", json={"email": "n@example.com", "full_name": "N", "password": "short"}, headers=admin)
    assert r.status_code == 400


# ---------- repos, scans, visibility ----------
def test_users_never_see_the_repository_identity(client, admin, user, repo):
    r = client.get("/repos", headers=user).json()[0]
    assert r["name"] == f"Repository #{repo['id']}" and r["url"] == "" and r["branch"] is None
    admin_view = client.get("/repos", headers=admin).json()[0]
    assert admin_view["url"] == "https://github.com/acme/shop"


def test_repo_url_safety(client, admin):
    for bad in ["http://github.com/a/b", "https://localhost/a/b", "https://10.0.0.5/a/b", "https://169.254.169.254/x",
                "https://user:pw@github.com/a/b", "https://github.com:8443/a/b", "https://thing.internal/a"]:
        assert client.post("/repos", json={"url": bad}, headers=admin).status_code == 400, bad


def test_demo_scan_fix_test_review_flow(client, admin, user, repo):
    scan = client.post(f"/repos/{repo['id']}/scans", headers=user).json()
    detail = client.get(f"/scans/{scan['id']}", headers=user).json()
    assert detail["status"] == "completed" and detail["demo"] and len(detail["findings"]) == 4
    assert detail["findings"][0]["severity"] == "critical"
    assert "github.com" not in detail["log"]
    fid = detail["findings"][0]["id"]
    f = client.post(f"/findings/{fid}/fix", headers=user).json()
    assert f["fix_status"] == "ready" and f["fix_versions"][0]["number"] == 1
    f = client.post(f"/findings/{fid}/add-test?version=1", headers=user).json()
    assert f["fix_version"] == 2 and len(f["fix_versions"][1]["test_stages"]) == 2
    rev = client.post(f"/findings/{fid}/reviews", json={"fix_version": 2, "note": "tested by hand"}, headers=user)
    assert rev.status_code == 201
    assert client.post(f"/findings/{fid}/reviews", json={"fix_version": 2}, headers=user).status_code == 409
    rid = rev.json()["id"]
    assert client.post(f"/reviews/{rid}/decision", json={"action": "approve"}, headers=user).status_code == 403
    assert client.post(f"/reviews/{rid}/decision", json={"action": "request_changes", "note": ""}, headers=admin).status_code == 400
    ok = client.post(f"/reviews/{rid}/decision", json={"action": "approve", "note": ""}, headers=admin).json()
    assert ok["status"] == "approved"
    q = client.post(f"/reviews/{rid}/queue", headers=admin).json()
    assert q["queued_at"] and q["steps_done"] == []
    # the user's view of their own review hides the repository and the Publisher
    mine = client.get("/reviews", headers=user).json()[0]
    assert mine["repo_url"] == "" and mine["queued_at"] is None and mine["target_name"].startswith("Repository #")


def test_users_cannot_dismiss_findings(client, admin, user, repo):
    scan = client.post(f"/repos/{repo['id']}/scans", headers=admin).json()
    fid = client.get(f"/scans/{scan['id']}", headers=admin).json()["findings"][0]["id"]
    assert client.post(f"/findings/{fid}/dismiss", json={"reason": "x"}, headers=user).status_code == 403
    assert client.post(f"/findings/{fid}/dismiss", json={"reason": "fp"}, headers=admin).json()["dismissed_at"]


def test_repeated_finding_links_to_the_earlier_scan(client, admin, repo):
    a = client.post(f"/repos/{repo['id']}/scans", headers=admin).json()
    b = client.post(f"/repos/{repo['id']}/scans", headers=admin).json()
    f1 = client.get(f"/scans/{a['id']}", headers=admin).json()["findings"][0]
    f2 = client.get(f"/scans/{b['id']}", headers=admin).json()["findings"][0]
    assert f2["known_from"]["finding_id"] == f1["id"] and f1["known_from"] is None


def test_report_markdown_for_user_hides_repo(client, admin, user, repo):
    scan = client.post(f"/repos/{repo['id']}/scans", headers=admin).json()
    fid = client.get(f"/scans/{scan['id']}", headers=admin).json()["findings"][0]["id"]
    rep = client.get(f"/findings/{fid}/report", headers=user).json()
    assert rep["repo_url"] is None and rep["target"].startswith("Repository #")
    assert client.get(f"/findings/{fid}/report?format=md", headers=user).text.startswith("# ")


# ---------- suggestions ----------
def test_suggestion_is_checked_before_saving(client, user, monkeypatch):
    from app import repo_check

    monkeypatch.setattr(repo_check, "check", lambda url: (url, {"full_name": "a/b"}))
    r = client.post("/repo-suggestions", json={"url": "https://github.com/a/b", "details": "x"}, headers=user)
    assert r.status_code == 201 and r.json()["repo_info"]["full_name"] == "a/b" and r.json()["repository_id"] is None
    assert client.post("/repo-suggestions", json={"url": "https://github.com/a/b"}, headers=user).status_code == 409


def test_suggestion_that_is_not_a_repository_is_refused(client, user):
    assert client.post("/repo-suggestions", json={"url": "https://github.com/a/b"}, headers=user).status_code in (400, 503)


# ---------- monitoring ----------
def _site(client, admin, **kw):
    body = {"url": "https://shop.example.com", "repo_url": "https://github.com/acme/shop", "name": "Shop",
            "interval_minutes": 5, "auto_merge": True, "verify_preview": True, "rollback_on_failure": True} | kw
    r = client.post("/maintenance", json=body, headers=admin)
    assert r.status_code == 201, r.text
    return r.json()


def test_monitoring_is_admin_only_and_users_cannot_ingest(client, admin, user):
    t = _site(client, admin)
    assert client.get(f"/maintenance/{t['id']}", headers=user).status_code == 403
    assert client.post(f"/maintenance/{t['id']}/logs", json={"message": "x"}).status_code == 401
    assert client.post(f"/maintenance/{t['id']}/logs", json={"message": "x"}, headers={"X-Ingest-Token": "wrong"}).status_code == 401


def test_down_twice_triages_and_starts_an_auto_fix(client, admin, monkeypatch):
    t = _site(client, admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (False, "HTTP 500"))
    client.post(f"/maintenance/{t['id']}/check", headers=admin)
    d = client.post(f"/maintenance/{t['id']}/check", headers=admin).json()
    kinds = [e["kind"] for e in d["events"]]
    assert "fix_started" in kinds and d["status"] == "fixing" and d["incidents"] == 1
    with SessionLocal() as db:
        scan = db.scalar(__import__("sqlalchemy").select(__import__("app.models", fromlist=["Scan"]).Scan))
        assert scan.auto and scan.status == "completed"


def test_owner_only_failure_is_diagnosed_not_fixed(client, admin, monkeypatch):
    t = _site(client, admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (False, "No reply: ConnectError: getaddrinfo ENOTFOUND shop.example.com"))
    client.post(f"/maintenance/{t['id']}/check", headers=admin)
    d = client.post(f"/maintenance/{t['id']}/check", headers=admin).json()
    kinds = [e["kind"] for e in d["events"]]
    assert "awaiting_owner" in kinds and "fix_started" not in kinds and d["status"] == "error"


def test_recovery(client, admin, monkeypatch):
    t = _site(client, admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (False, "HTTP 500"))
    client.post(f"/maintenance/{t['id']}/check", headers=admin)
    client.post(f"/maintenance/{t['id']}/check", headers=admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (True, "HTTP 200"))
    d = client.post(f"/maintenance/{t['id']}/check", headers=admin).json()
    assert d["status"] == "recovered" and d["events"][0]["kind"] == "recovered"


def test_runaway_guard_pauses_fixing(client, admin, monkeypatch):
    t = _site(client, admin)
    monkeypatch.setattr(maintenance, "probe", lambda url: (False, "HTTP 500"))
    for _ in range(2):
        client.post(f"/maintenance/{t['id']}/check", headers=admin)
    with SessionLocal() as db:
        tt = db.get(MaintenanceTarget, t["id"])
        tt.status, tt.fail_streak = "down", 1
        db.commit()
        # a second incident with the same error signature is the second fix attempt
    d = None
    for _ in range(3):
        d = client.post(f"/maintenance/{t['id']}/check", headers=admin).json()
        with SessionLocal() as db:
            tt = db.get(MaintenanceTarget, t["id"])
            if tt.status == "fixing":
                tt.status = "down"
                db.commit()
    assert "throttled" in [e["kind"] for e in d["events"]]


def test_log_ingest_feeds_the_scan_focus_and_redacts_secrets(client, admin):
    t = _site(client, admin)
    h = {"X-Ingest-Token": t["ingest_token"]}
    body = {"level": "error", "message": "boom for bob@example.com with api_key=sk_live_ABCDEFGH1234", "stack": "at x.js:1"}
    assert client.post(f"/maintenance/{t['id']}/logs", json=body, headers=h).status_code == 202
    client.post(f"/maintenance/{t['id']}/logs", json=body, headers=h)
    d = client.get(f"/maintenance/{t['id']}", headers=admin).json()
    assert "bob@example.com" not in d["recent_log"] and "sk_live" not in d["recent_log"]
    assert "fix_started" in [e["kind"] for e in d["events"]]
    with SessionLocal() as db:
        from app.models import Scan
        assert db.scalars(select(Scan)).first().focus and "sk_live" not in db.scalars(select(Scan)).first().focus


def test_activity_log_records_sign_in_and_lifecycle(client, admin):
    t = _site(client, admin)
    client.delete(f"/maintenance/{t['id']}", headers=admin)
    acts = [i["action"] for i in client.get("/activity", headers=admin).json()["items"]]
    assert {"login", "target_created", "target_deleted"} <= set(acts)
    assert client.get("/activity?category=monitoring", headers=admin).json()["total"] == 2


def test_usage_lists_every_account(client, admin, user):
    from app import usage
    usage.act_as(1)
    usage.record("groq", "m", 10, 5, "Fixer")
    d = client.get("/usage?period=all", headers=admin).json()
    assert len(d["people"]) == 2 and d["total"]["total_tokens"] == 15 and d["agents"][0]["name"] == "Fixer"


# ---------- pure logic ----------
def test_blast_radius():
    small = "--- a/app/util.py\n+++ b/app/util.py\n@@ -1 +1 @@\n-a\n+b\n"
    assert blast_radius.assess(small) is None
    assert blast_radius.assess(small.replace("app/util.py", "app/auth/login.py"))
    assert blast_radius.assess(small.replace("app/util.py", "alembic/versions/x.py"))
    big = "--- a/x.py\n+++ b/x.py\n@@ -1 +1 @@\n" + "+line\n" * 200
    assert blast_radius.assess(big)


def test_triage_routes():
    assert not triage.triage("getaddrinfo ENOTFOUND", "")["fixable"]
    assert not triage.triage("SSL certificate has expired", "")["fixable"]
    assert not triage.triage("Stripe API is down", "")["fixable"]
    assert triage.triage("TypeError: cannot read properties of undefined", "HTTP 500")["fixable"]
    assert not triage.triage("out of memory", "", repo_config_signal=False)["fixable"]
    assert triage.triage("out of memory", "", repo_config_signal=True)["fixable"]


def test_redact():
    r = maintenance.redact("Authorization: Bearer abcdefghijkl and password=hunter2hunter and a@b.co")
    assert "abcdefghijkl" not in r and "hunter2hunter" not in r and "a@b.co" not in r


def test_severity():
    assert severity.assess("SQL injection in search").value == "critical"
    assert severity.assess("typo in docs").value == "low"
