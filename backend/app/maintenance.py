"""THE PRODUCT: watch live sites, run health checks, open incidents, run the auto-fix chain, and keep it safe.

Down (2 failed checks in a row) -> triage -> (code-fixable) auto scan -> fix -> sandbox -> pull request ->
(own repos only) blast-radius check, preview check, auto-merge -> recovered, or auto-rollback.
Runaway guard pauses fixing when the same error recurs or too many fixes start in a short time.
"""
import hashlib
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import activity, blast_radius, github_settings, jobs, notifications, publisher, triage
from .github_client import GitHub, GitHubError, parse_repo_url
from .models import Finding, MaintenanceEvent, MaintenanceTarget, Scan, ScanStatus, Submission, TestRun, TestRunStatus, User

log = logging.getLogger(__name__)

DOWN_THRESHOLD = 2
RUNAWAY_WINDOW = timedelta(hours=6)
RUNAWAY_MAX_FIXES = 3
SAME_ERROR_MAX = 2
ROLLBACK_GRACE = timedelta(minutes=15)
FIX_TIMEOUT = timedelta(hours=2)
NO_PR_WAIT = timedelta(minutes=30)
CONFIG_FILES = ("Dockerfile", "docker-compose.yml", "vercel.json", "render.yaml", "fly.toml", "netlify.toml",
                "Procfile", "railway.json", "app.yaml", "serverless.yml")

_REDACT = [
    (re.compile(r"(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}"), r"\1 [redacted]"),
    (re.compile(r"(?i)\b((?:api|secret|access|auth|private)[_-]?(?:key|token|secret)|token|password|passwd|pwd|secret)"
                r"(\s*[:=]\s*|\"\s*:\s*\")([^\s\"',;&]{4,})"), r"\1\2[redacted]"),
    (re.compile(r"\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}"), "[redacted]"),
    (re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b"), "[redacted]"),
    (re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}"), "[redacted]"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "[email]"),
]


def redact(text: str | None) -> str:
    out = text or ""
    for rx, rep in _REDACT:
        out = rx.sub(rep, out)
    return out


def _now() -> datetime:
    return datetime.now(timezone.utc)


def new_token() -> str:
    return "nst_" + secrets.token_urlsafe(24)


def probe(url: str) -> tuple[bool, str]:
    """Healthy = a reply with status < 500. Down = a 5xx or no reply."""
    try:
        r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": "Nursing-HealthCheck/1.0"})
    except httpx.HTTPError as e:
        return False, f"No reply: {e.__class__.__name__}: {e}"
    return r.status_code < 500, f"HTTP {r.status_code}"


def signature(detail: str) -> str:
    return hashlib.sha256(re.sub(r"\d+", "#", redact(detail))[:300].encode()).hexdigest()[:8]


def add_event(db: Session, target: MaintenanceTarget, kind: str, message: str, scan_id: int | None = None,
              pr_url: str | None = None, commit_sha: str | None = None, mail: str | None = None,
              mail_detail: str | None = None) -> MaintenanceEvent:
    ev = MaintenanceEvent(target_id=target.id, kind=kind, message=redact(message), scan_id=scan_id, pr_url=pr_url,
                          commit_sha=commit_sha)
    db.add(ev)
    db.commit()  # announce first, then email (best effort)
    if mail:
        notifications.notify(db, target, mail, mail_detail or message, pr_url)
    return ev


def _events(target: MaintenanceTarget, kind: str | None = None) -> list[MaintenanceEvent]:
    return [e for e in target.events if kind is None or e.kind == kind]


def _latest_fix(target: MaintenanceTarget) -> MaintenanceEvent | None:
    fx = _events(target, "fix_started")
    return fx[-1] if fx else None


def _since(target: MaintenanceTarget, kind: str, after: MaintenanceEvent | None) -> list[MaintenanceEvent]:
    return [e for e in target.events if e.kind == kind and (after is None or e.id > after.id)]


def repo_busy(db: Session, repository_id: int) -> bool:
    """Is a scan (with its fix and tests) already running on this repository?"""
    return db.scalar(select(Scan.id).where(Scan.repository_id == repository_id,
                                           Scan.status.in_([ScanStatus.queued.value, ScanStatus.running.value])).limit(1)) is not None


def _reported_by_site(target: MaintenanceTarget) -> bool:
    """Was the current incident started by error reports from the site itself (not by a failed HTTP check)?"""
    fx = _latest_fix(target)
    before = [e for e in _events(target, "check_failed") if fx is None or e.id < fx.id][-DOWN_THRESHOLD:]
    return any("reported by the site" in e.message for e in before)


def owner_login(db: Session) -> str | None:
    t = github_settings.token(db)
    if not t:
        return None
    try:
        return GitHub(t).user()["login"]
    except GitHubError:
        return None


def is_own_repo(db: Session, target: MaintenanceTarget) -> bool:
    """Auto-merge and auto-rollback apply only to the operator's OWN repositories."""
    parsed = parse_repo_url(target.repository.url)
    login = owner_login(db)
    return bool(parsed and login and parsed[0].lower() == login.lower())


def repo_has_config(db: Session, target: MaintenanceTarget) -> bool:
    parsed = parse_repo_url(target.repository.url)
    token = github_settings.token(db)
    if not parsed:
        return False
    try:
        items = GitHub(token).json("GET", f"/repos/{parsed[0]}/{parsed[1]}/contents/")
    except GitHubError:
        return False
    names = {i.get("name") for i in items} if isinstance(items, list) else set()
    return bool(names & set(CONFIG_FILES))


# ------------------------------------------------------------------ checks
def run_due(db: Session) -> int:
    """The scheduler's tick: probe every enabled site whose interval has passed; advance fixes in progress."""
    n = 0
    for t in list(db.scalars(select(MaintenanceTarget).where(MaintenanceTarget.enabled.is_(True)))):
        due = t.last_check_at is None or _now() - t.last_check_at >= timedelta(minutes=t.interval_minutes)
        if due:
            check(db, t)
            n += 1
        elif t.status == "fixing":
            advance(db, t)
    return n


def check(db: Session, target: MaintenanceTarget, manual: bool = False) -> None:
    ok, detail = probe(target.url)
    target.last_check_at = _now()
    target.checks_total += 1
    if ok:
        target.fail_streak = 0
        target.last_ok_at = _now()
        if target.status == "fixing" and _reported_by_site(target) and not _since(target, "merged", _latest_fix(target)):
            # The error came from the site's own report (the page still answers HTTP 200), so a passing check proves
            # nothing: keep working on the fix until it has been merged.
            db.commit()
            advance(db, target)
            return
        if target.status in ("fixing", "down", "error", "fixed"):
            fixed = bool(_since(target, "merged", _latest_fix(target)))
            target.status = "recovered"
            add_event(db, target, "recovered", "The site is healthy again" + (" after the fix was deployed." if fixed else "."),
                      mail="recovered", mail_detail="The site is answering normally again.")
        elif target.status == "pending":
            target.status = "ok"
            add_event(db, target, "check_ok", f"First health check passed ({detail}).")
        elif manual:
            add_event(db, target, "check_ok", f"Health check passed ({detail}).")
        else:
            db.commit()
        return
    register_failure(db, target, detail)


def register_failure(db: Session, target: MaintenanceTarget, detail: str) -> None:
    """A failed health check, or an error-level log from the site."""
    target.checks_failed += 1
    target.fail_streak += 1
    if target.fail_streak <= DOWN_THRESHOLD:
        add_event(db, target, "check_failed", f"Health check failed ({detail}). Failure {target.fail_streak} in a row.")
    if target.status == "fixing":
        advance(db, target)
    elif target.fail_streak >= DOWN_THRESHOLD and target.status != "error":
        start_incident(db, target, detail)
    else:
        db.commit()


def start_incident(db: Session, target: MaintenanceTarget, detail: str) -> None:
    reason = redact(target.recent_log or detail)
    target.status = "down"
    db.commit()
    notifications.notify(db, target, "down", reason)
    sig = signature(reason)
    # runaway guard
    recent = [e for e in _events(target, "fix_started") if _now() - e.created_at < RUNAWAY_WINDOW]
    same = [e for e in _events(target, "fix_started") if f"[sig:{sig}]" in e.message and _now() - e.created_at < timedelta(hours=24)]
    if len(recent) >= RUNAWAY_MAX_FIXES or len(same) >= SAME_ERROR_MAX:
        target.status = "error"
        why = "the same error keeps coming back" if len(same) >= SAME_ERROR_MAX else "too many fixes were tried in a short time"
        add_event(db, target, "throttled", f"Automatic fixing is paused: {why}. Please look at the site.",
                  mail="paused", mail_detail=f"Automatic fixing is paused because {why}.\n\nLast error:\n{reason}")
        return
    result = triage.triage(reason, detail, repo_has_config(db, target))
    if not result["fixable"]:
        target.status = "error"
        add_event(db, target, "diagnosed", f"Diagnosis ({result['category']}): {result['reason']}")
        add_event(db, target, "awaiting_owner", "This cannot be fixed by changing code. Waiting for you.",
                  mail="needs_owner", mail_detail=result["reason"])
        return
    if repo_busy(db, target.repository_id):
        db.commit()  # one scan per repository at a time: try again on the next check
        return
    owner = db.get(User, target.owner_id)
    scan = Scan(repository_id=target.repository_id, auto=True, requested_by_id=owner.id if owner else None,
                focus=reason[:6000], status=ScanStatus.queued.value)
    db.add(scan)
    db.flush()
    target.status = "fixing"
    add_event(db, target, "fix_started", f"Diagnosis: {result['reason']} Starting an automatic fix. [sig:{sig}]", scan_id=scan.id)
    jobs.start_scan(scan.id, auto=True)


# ------------------------------------------------------------------ the fix in progress
def advance(db: Session, target: MaintenanceTarget) -> None:
    fx = _latest_fix(target)
    if not fx or not fx.scan_id:
        db.commit()
        return
    scan = db.get(Scan, fx.scan_id)
    if scan is None:
        db.commit()
        return
    if scan.status in (ScanStatus.queued.value, ScanStatus.running.value):
        if _now() - fx.created_at > FIX_TIMEOUT:
            target.status = "error"
            add_event(db, target, "error", "The automatic fix took too long and was stopped.", mail="needs_owner",
                      mail_detail="The automatic fix took too long. Please look at the site.")
        else:
            db.commit()
        return
    if scan.status == ScanStatus.failed.value:
        target.status = "error"
        add_event(db, target, "error", f"The automatic scan failed: {scan.error}", mail="needs_owner",
                  mail_detail=f"The automatic scan failed: {scan.error}")
        return
    subs = list(db.scalars(select(Submission).join(Finding, Submission.finding_id == Finding.id)
                           .where(Finding.scan_id == scan.id).order_by(Submission.id.desc())))
    if not subs:
        if scan.warning and not scan.findings:  # the AI could not finish (e.g. usage limit): say so now, do not wait
            target.status = "error"
            add_event(db, target, "error", f"The scan could not finish its analysis: {scan.warning} Check the AI usage limits, then use Check now to try again.", scan_id=scan.id, mail="needs_owner",
                      mail_detail="The automatic scan could not finish because the AI was unavailable (a usage limit, most likely).")
            return
        if scan.finished_at and _now() - scan.finished_at > NO_PR_WAIT:
            target.status = "error"
            add_event(db, target, "error", "The scan finished but no pull request was opened.", mail="needs_owner",
                      mail_detail="Nursing could not produce a fix pull request. Please look at the site.")
        else:
            db.commit()
        return
    sub = subs[0]
    if db.scalar(select(TestRun.id).join(Finding, TestRun.finding_id == Finding.id).where(
            Finding.scan_id == scan.id, TestRun.status.in_([TestRunStatus.queued.value, TestRunStatus.running.value])).limit(1)) is not None:
        db.commit()  # the tests are still running: nothing is merged until they have finished
        return
    if not any(e.pr_url == sub.pr_url and e.kind == "pr_opened" for e in target.events):
        add_event(db, target, "pr_opened", f"Fix opened: {sub.pr_title or 'pull request #' + str(sub.pr_number)}",
                  scan_id=scan.id, pr_url=sub.pr_url, mail="fix_opened", mail_detail="A fix was written and tested, and a pull request was opened.")
    own = is_own_repo(db, target)
    merged_ev = next((e for e in _since(target, "merged", fx)), None)
    if sub.status == "open" and not merged_ev:
        if not (own and target.auto_merge):
            db.commit()
            return
        _try_merge(db, target, sub, fx)
    elif merged_ev and own and target.rollback_on_failure and target.fail_streak > 0:
        if _now() - merged_ev.created_at > ROLLBACK_GRACE and not _since(target, "rolled_back", fx) \
                and not _since(target, "rollback_failed", fx):
            rollback(db, target, merged_ev, automatic=True)
            return
    db.commit()


def _try_merge(db: Session, target: MaintenanceTarget, sub: Submission, fx: MaintenanceEvent) -> None:
    diff = (sub.fix_version.diff if sub.fix_version else sub.finding.fix_diff) or ""
    hold = blast_radius.assess(diff)
    if hold:
        if not _since(target, "held_for_review", fx):
            activity.record(db, None, "fix_held", f"Fix for {target.name} held for review: {hold}", "target", target.id)
            add_event(db, target, "held_for_review", f"The fix is held for your review because {hold}.", pr_url=sub.pr_url,
                      mail="held", mail_detail=f"The fix was not merged automatically because {hold}. Review it, then merge it yourself.")
        return
    token = github_settings.token(db)
    owner, repo = sub.repo_full_name.split("/")
    if target.verify_preview:
        try:
            ps = publisher.preview_status(token, owner, repo, sub.pr_number)
        except GitHubError:
            ps = {"state": "none", "url": None}
        if ps["state"] == "pending":
            return
        if ps["state"] == "failure":
            if not _since(target, "preview_failed", fx):
                add_event(db, target, "preview_failed", "The preview deployment failed, so the fix was not merged.", pr_url=sub.pr_url)
            return
        if ps["state"] == "success":
            if ps["url"]:
                ok, d = probe(ps["url"])
                if not ok:
                    if not _since(target, "preview_failed", fx):
                        add_event(db, target, "preview_failed", f"The preview site is not healthy ({d}), so the fix was not merged.", pr_url=sub.pr_url)
                    return
            if not _since(target, "preview_ok", fx):
                add_event(db, target, "preview_ok", "The preview deployment is healthy.", pr_url=sub.pr_url)
    try:
        sha = publisher.merge_pull_request(token, owner, repo, sub.pr_number)
    except GitHubError:
        return  # not mergeable yet (checks pending): try again next tick
    sub.status, sub.decided_at = "merged", _now()
    activity.record(db, None, "fix_merged", f"Fix for {target.name} merged automatically", "target", target.id)
    target.status = "fixing"
    add_event(db, target, "merged", "The fix was merged. Your host will deploy it.", pr_url=sub.pr_url, commit_sha=sha,
              mail="fix_merged", mail_detail="The fix was merged to your main branch. Your host should redeploy now.")


def rollback(db: Session, target: MaintenanceTarget, merged: MaintenanceEvent, automatic: bool) -> None:
    token = github_settings.token(db)
    parsed = parse_repo_url(target.repository.url)
    if not token or not parsed or not merged.commit_sha:
        add_event(db, target, "rollback_failed", "Could not roll back: a GitHub token and the merge commit are needed.")
        return
    try:
        out = publisher.revert_commit(token, f"{parsed[0]}/{parsed[1]}", merged.commit_sha, target.repository.branch,
                                      github_settings.author(db), lambda m: None)
    except Exception as e:
        add_event(db, target, "rollback_failed", f"The rollback failed: {e}", mail="needs_owner",
                  mail_detail=f"The fix did not restore the site and the rollback failed: {e}")
        return
    activity.record(db, None, "fix_rolled_back", f"Fix for {target.name} rolled back", "target", target.id)
    add_event(db, target, "rolled_back", ("The fix did not restore the site, so it was rolled back."
                                          if automatic else "The fix was reverted by hand."),
              pr_url=out["url"], commit_sha=out["sha"], mail="rolled_back",
              mail_detail="The merged fix did not restore the site and was reverted.")


def revert_event(db: Session, target: MaintenanceTarget, event_id: int) -> None:
    ev = next((e for e in target.events if e.id == event_id and e.kind == "merged"), None)
    if not ev:
        raise ValueError("That is not a merged fix.")
    rollback(db, target, ev, automatic=False)


# ------------------------------------------------------------------ log ingest and metrics
def ingest_log(db: Session, target: MaintenanceTarget, level: str, message: str, stack: str = "", url: str = "") -> None:
    text = redact("\n".join(x for x in [f"[{level}] {message}", stack, f"at {url}" if url else ""] if x))[:6000]
    target.recent_log, target.recent_log_at = text, _now()
    if level.lower() in ("error", "fatal", "critical"):
        register_failure(db, target, "Error reported by the site: " + redact(message)[:200])
    else:
        db.commit()


def compute_metrics(target: MaintenanceTarget) -> dict:
    total, failed = target.checks_total, target.checks_failed
    uptime = round(100 * (total - failed) / total, 2) if total else None
    down_at, durations = None, []
    for e in target.events:
        if e.kind in ("check_failed", "fix_started") and down_at is None:
            down_at = e.created_at
        elif e.kind == "recovered" and down_at is not None:
            durations.append((e.created_at - down_at).total_seconds() / 60)
            down_at = None
    return {
        "uptime_pct": uptime,
        "incidents": len(_events(target, "fix_started")),
        "prs_opened": len(_events(target, "pr_opened")),
        "fixes_merged": len(_events(target, "merged")),
        "rollbacks": len(_events(target, "rolled_back")),
        "mttr_minutes": round(sum(durations) / len(durations), 1) if durations else None,
    }
