"""Turns rows into the JSON the website expects. Normal users never get the repository identity, GitHub links,
the AI engine or money amounts: that is stripped here, on the server."""
from .. import maintenance
from ..agents.pipeline import has_checkpoint
from ..config import settings
from ..deps import is_admin
from ..models import Finding, FixReview, MaintenanceTarget, Repository, Scan, Submission, TestRun, User
from ..visibility import Redactor, repo_label

SEND_STEPS = 5
MANUAL_STEPS = {1}


def _repo_urls(*scans_or_repos) -> list[str]:
    urls = []
    for x in scans_or_repos:
        repo = x if isinstance(x, Repository) else getattr(x, "repository", None)
        if repo:
            urls.append(repo.url)
    return urls


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role, "is_active": u.is_active,
            "locked_until": u.locked_until, "created_at": u.created_at}


def scan_summary(s: Scan) -> dict:
    return {"id": s.id, "status": s.status, "demo": s.demo, "created_at": s.created_at, "finished_at": s.finished_at,
            "finding_count": len(s.findings), "auto": s.auto}


def repo_out(r: Repository, viewer: User) -> dict:
    admin = is_admin(viewer)
    latest = r.scans[0] if r.scans else None
    return {"id": r.id, "owner_id": r.owner_id, "name": r.name if admin else repo_label(r.id),
            "url": r.url if admin else "", "branch": r.branch if admin else None,
            "source": r.source if admin else "manual", "source_detail": r.source_detail if admin else None,
            "created_at": r.created_at, "latest_scan": scan_summary(latest) if latest else None}


def test_run_out(t: TestRun) -> dict:
    return {"id": t.id, "fix_version": t.fix_version.number if t.fix_version else None, "status": t.status,
            "step": t.step, "project": t.project, "before": t.before, "after": t.after, "summary": t.summary,
            "output": t.output, "created_at": t.created_at, "finished_at": t.finished_at, "stages": t.stages or []}


def fix_version_out(v) -> dict:
    return {"id": v.id, "number": v.number, "explanation": v.explanation, "diff": v.diff, "feedback": v.feedback,
            "test_stages": v.test_stages or [], "created_at": v.created_at}


def pr_status_for(f: Finding) -> str | None:
    return f.submissions[-1].status if f.submissions else None


def known_from(f: Finding) -> dict | None:
    p = f.previous_finding_id and next(iter([x for x in [_get_prev(f)] if x]), None)
    if not p:
        return None
    return {"finding_id": p.id, "scan_id": p.scan_id, "found_at": p.created_at,
            "fix_version": p.fix_versions[-1].number if p.fix_versions else None,
            "pr_status": pr_status_for(p), "review_status": p.reviews[-1].status if p.reviews else None}


def _get_prev(f: Finding):
    from sqlalchemy.orm import object_session

    s = object_session(f)
    return s.get(Finding, f.previous_finding_id) if s else None


def finding_out(f: Finding, viewer: User) -> dict:
    admin = is_admin(viewer)
    red = Redactor(admin, _repo_urls(f.scan))
    reviews = f.reviews if admin else [r for r in f.reviews if r.submitted_by_id == viewer.id]
    return {
        "id": f.id, "scan_id": f.scan_id, "kind": f.kind, "severity": f.severity, "title": red.text(f.title),
        "file_path": f.file_path, "line": f.line, "description": red.text(f.description),
        "evidence": f.evidence, "verifier_notes": red.text(f.verifier_notes),
        "fix_status": "running" if f.fix_running else ("ready" if f.fix_versions else "none"),
        "fix_explanation": red.text(f.fix_explanation),
        "fix_diff": f.fix_diff, "fix_version": f.fix_versions[-1].number if f.fix_versions else None,
        "fix_versions": [fix_version_out(v) | {"explanation": red.text(v.explanation), "feedback": red.text(v.feedback)}
                         for v in f.fix_versions],
        "submissions": [submission_out(s, viewer) for s in f.submissions] if admin else [],
        "admin_reviews": [review_out(r, viewer) for r in reviews],
        "dismissed_at": f.dismissed_at, "dismissed_reason": red.text(f.dismissed_reason) or "",
        "known_from": known_from(f), "test_runs": [test_run_out(t) for t in f.test_runs],
    }


def scan_out(s: Scan, viewer: User) -> dict:
    red = Redactor(is_admin(viewer), _repo_urls(s))
    return {**scan_summary(s), "repository_id": s.repository_id, "error": red.text(s.error),
            "warning": s.warning, "log": red.text(s.log) or "", "resumable": s.status == "failed" and has_checkpoint(s),
            "findings": [finding_out(f, viewer) for f in s.findings]}


def steps_done(r: FixReview) -> list[int]:
    done = [n for n in (r.steps_done or []) if n in MANUAL_STEPS]
    if r.head_sha:
        done.append(2)
    if r.tested_at:
        done.append(3)
    if r.pr_title and r.pr_body:
        done.append(4)
    if r.sent_at:
        done.append(5)
    return sorted(set(done))


def review_out(r: FixReview, viewer: User) -> dict:
    admin = is_admin(viewer)
    f = r.finding
    red = Redactor(admin, _repo_urls(f.scan))
    repo = f.scan.repository
    out = {
        "id": r.id, "finding_id": r.finding_id, "fix_version": r.fix_version.number if r.fix_version else None,
        "status": r.status, "user_note": red.text(r.user_note), "admin_note": red.text(r.admin_note),
        "submitted_by": (r.submitted_by.full_name or r.submitted_by.email) if r.submitted_by else "",
        "reviewed_at": r.reviewed_at, "created_at": r.created_at,
        "new": (not r.admin_seen) if admin else r.user_has_update,
        "finding_title": red.text(f.title), "severity": f.severity, "kind": f.kind, "file_path": f.file_path,
        "scan_id": f.scan_id, "target_name": (repo.name if admin and repo else repo_label(repo.id if repo else None)),
        "repo_url": repo.url if admin and repo else "",
        "latest_fix_version": f.fix_versions[-1].number if f.fix_versions else None,
        "pr_status": pr_status_for(f), "queued_at": r.queued_at, "steps_done": steps_done(r), "sent_at": r.sent_at,
        "agent_status": r.agent_status, "agent_error": r.agent_error, "agent_log": r.agent_log,
        "fork_repo": r.fork_repo, "branch": r.branch, "base_branch": r.base_branch, "head_sha": r.head_sha,
        "tested_at": r.tested_at, "testing_notes": r.testing_notes, "pr_title": r.pr_title, "pr_body": r.pr_body,
    }
    if not admin:  # users never see the Publisher's progress or where the fix went
        out.update(queued_at=None, steps_done=[], sent_at=None, agent_status="", agent_error=None, agent_log="",
                   fork_repo=None, branch=None, base_branch=None, head_sha=None, tested_at=None, testing_notes="",
                   pr_title="", pr_body="")
    return out


def submission_out(s: Submission, viewer: User | None = None) -> dict:
    f = s.finding
    return {
        "id": s.id, "finding_id": s.finding_id, "fix_version": s.fix_version.number if s.fix_version else None,
        "pr_url": s.pr_url, "repo_full_name": s.repo_full_name, "pr_number": s.pr_number, "pr_title": s.pr_title,
        "status": s.status, "feedback": s.feedback, "feedback_count": s.feedback_count, "has_update": s.has_update,
        "last_checked_at": s.last_checked_at, "check_error": s.check_error, "decided_at": s.decided_at,
        "created_at": s.created_at, "finding_title": f.title, "scan_id": f.scan_id, "revising": s.revising,
        "head_repo": s.head_repo, "head_branch": s.head_branch, "agent_status": s.agent_status,
        "agent_error": s.agent_error, "agent_log": s.agent_log, "test_branch": s.test_branch, "test_sha": s.test_sha,
        "test_fix_version": s.test_fix_version.number if s.test_fix_version else None,
    }


def target_out(t: MaintenanceTarget) -> dict:
    m = maintenance.compute_metrics(t)
    return {"id": t.id, "name": t.name, "url": t.url, "repository_id": t.repository_id, "repo_url": t.repository.url, "repo_branch": t.repository.branch,
            "enabled": t.enabled, "auto_merge": t.auto_merge, "verify_preview": t.verify_preview,
            "rollback_on_failure": t.rollback_on_failure, "interval_minutes": t.interval_minutes, **m,
            "status": t.status, "last_check_at": t.last_check_at, "last_ok_at": t.last_ok_at,
            "fail_streak": t.fail_streak, "created_at": t.created_at, "event_count": len(t.events),
            "ingest_token": t.ingest_token, "recent_log": t.recent_log, "recent_log_at": t.recent_log_at,
            "notify_email": t.notify_email, "notifications_enabled": settings.notifications_enabled}


def event_out(e) -> dict:
    return {"id": e.id, "created_at": e.created_at, "kind": e.kind, "message": e.message, "scan_id": e.scan_id,
            "pr_url": e.pr_url, "commit_sha": e.commit_sha}


def target_detail(t: MaintenanceTarget) -> dict:
    return target_out(t) | {"events": [event_out(e) for e in reversed(t.events)]}
