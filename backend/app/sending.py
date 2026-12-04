"""Background work behind the Publisher buttons: each item keeps a progress log (agent_status/agent_log)."""
import logging
from datetime import datetime, timezone

from . import github_settings, publisher, submissions
from .agents import pr_writer
from .database import SessionLocal
from .github_client import GitHubError, parse_repo_url, redact
from .models import FixReview, Submission

log = logging.getLogger(__name__)


def _stamp(msg: str) -> str:
    return f"[{datetime.now(timezone.utc):%H:%M:%S}] {msg}\n"


def _logger(model, id_: int):
    def write(msg: str) -> None:
        with SessionLocal() as db:
            row = db.get(model, id_)
            if row:
                row.agent_log = ((row.agent_log or "") + _stamp(msg))[-publisher.MAX_LOG_CHARS:]
                db.commit()
    return write


def _fail(model, id_: int, error: str) -> None:
    with SessionLocal() as db:
        row = db.get(model, id_)
        row.agent_status, row.agent_error = "", redact(str(error), github_settings.token(db))[:1000]
        db.commit()


def prepare_branch(review_id: int) -> None:
    """Fork, clone, branch, apply the fix, commit and push. No pull request is opened."""
    with SessionLocal() as db:
        r = db.get(FixReview, review_id)
        f = r.finding
        token = github_settings.token(db)
        if not token:
            r.agent_status, r.agent_error = "", "Add a GitHub token first."
            db.commit()
            return
        r.agent_status, r.agent_error, r.agent_log = "pushing", None, ""
        r.tested_at = None
        db.commit()
        diff = (r.fix_version.diff if r.fix_version else f.fix_diff) or ""
        url, branch_hint = f.scan.repository.url, f.scan.repository.branch
        title, kind = f.title, f.kind
        author = github_settings.author(db)
    write = _logger(FixReview, review_id)
    try:
        out = publisher.prepare_branch(token, url, branch_hint, title, kind, diff, author, write)
    except (publisher.PublishError, GitHubError) as e:
        _fail(FixReview, review_id, str(e))
        return
    except Exception as e:
        log.warning("prepare_branch failed", exc_info=True)
        _fail(FixReview, review_id, f"Unexpected error: {e}")
        return
    with SessionLocal() as db:
        r = db.get(FixReview, review_id)
        r.fork_repo, r.branch, r.base_branch, r.head_sha = out["fork_repo"], out["branch"], out["base_branch"], out["head_sha"]
        r.agent_status = ""
        db.commit()


def write_pr_text(review_id: int) -> None:
    with SessionLocal() as db:
        r = db.get(FixReview, review_id)
        r.agent_status, r.agent_error = "writing", None
        db.commit()
        f = r.finding
        diff = (r.fix_version.diff if r.fix_version else f.fix_diff) or ""
        notes = r.testing_notes
    try:
        title, body = pr_writer.write(f, diff, notes)
    except Exception as e:
        _fail(FixReview, review_id, f"Could not write the pull request text: {e}")
        return
    with SessionLocal() as db:
        r = db.get(FixReview, review_id)
        r.pr_title, r.pr_body, r.agent_status = title, body, ""
        db.commit()


def open_pr(review_id: int, user_id: int | None) -> Submission:
    """Open the pull request from fork-owner:branch into the original repository and start tracking it."""
    with SessionLocal() as db:
        r = db.get(FixReview, review_id)
        f = r.finding
        token = github_settings.token(db)
        if not token:
            raise publisher.PublishError("Add a GitHub token first.")
        parsed = parse_repo_url(f.scan.repository.url)
        if not parsed or not r.branch or not r.fork_repo:
            raise publisher.PublishError("Push the fix to a branch first.")
        pr = publisher.open_pull_request(token, f"{parsed[0]}/{parsed[1]}", r.fork_repo, r.branch, r.base_branch or "main",
                                         r.pr_title, r.pr_body)
        existing = next((s for s in f.submissions if s.pr_number == pr["number"]), None)
        sub = existing or submissions.track(db, f, pr["url"], user_id, r.fix_version)
        r.sent_at = datetime.now(timezone.utc)
        db.commit()
        return sub


def push_version(submission_id: int, number: int | None) -> None:
    """Push a revised fix version to <pr-branch>-vN-test on the fork. The pull request does not change."""
    with SessionLocal() as db:
        s = db.get(Submission, submission_id)
        token = github_settings.token(db)
        f = s.finding
        version = next((v for v in f.fix_versions if v.number == number), None) or (f.fix_versions[-1] if f.fix_versions else None)
        if not token or not version or not s.head_repo or not s.head_branch:
            s.agent_error = "Needs a token, a newer fix version and a checked pull request."
            s.agent_status = ""
            db.commit()
            return
        s.agent_status, s.agent_error, s.agent_log = "pushing", None, ""
        db.commit()
        old = s.fix_version.diff if s.fix_version else ""
        head_repo, head_branch, new_diff, vnum, author, vid = s.head_repo, s.head_branch, version.diff, version.number, github_settings.author(db), version.id
    write = _logger(Submission, submission_id)
    try:
        out = publisher.push_revision(token, head_repo, head_branch, old, new_diff, vnum, author, write)
    except (publisher.PublishError, GitHubError) as e:
        _fail(Submission, submission_id, str(e))
        return
    with SessionLocal() as db:
        s = db.get(Submission, submission_id)
        s.test_branch, s.test_sha, s.test_fix_version_id, s.agent_status = out["test_branch"], out["test_sha"], vid, ""
        db.commit()
