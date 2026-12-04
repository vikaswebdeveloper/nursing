"""Pull-request tracking: reads a PR's status and the comments of everyone except its author."""
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from . import github_settings
from .github_client import GitHub, GitHubError, parse_repo_url
from .models import Finding, FixVersion, Submission, SubmissionStatus

PR_URL_RE = re.compile(r"^https://github\.com/([\w.-]+)/([\w.-]+)/pull/(\d+)/?(?:[#?].*)?$", re.IGNORECASE)
CHECK_EVERY = timedelta(hours=1)
MAX_CHECKS_PER_TICK = 10
LOCK_ID = 842_517_302
MAX_FEEDBACK_CHARS = 20_000


class SubmissionError(ValueError):
    pass


def parse_pr_url(url: str) -> tuple[str, str, int]:
    m = PR_URL_RE.match((url or "").strip())
    if not m:
        raise SubmissionError("That is not a GitHub pull request link.")
    return m.group(1), m.group(2), int(m.group(3))


def track(db: Session, finding: Finding, pr_url: str, user_id: int | None, fix_version: FixVersion | None = None,
          check: bool = True) -> Submission:
    owner, repo, number = parse_pr_url(pr_url)
    repo_url = finding.scan.repository.url if finding.scan.repository else ""
    parsed = parse_repo_url(repo_url)
    if not parsed or (parsed[0].lower(), parsed[1].lower()) != (owner.lower(), repo.lower()):
        raise SubmissionError("The pull request must be on the same repository as the finding.")
    full = f"{owner}/{repo}"
    for s in finding.submissions:
        if s.repo_full_name.lower() == full.lower() and s.pr_number == number:
            raise SubmissionError("That pull request is already tracked.")
    sub = Submission(finding_id=finding.id, fix_version_id=fix_version.id if fix_version else None, user_id=user_id,
                     pr_url=f"https://github.com/{full}/pull/{number}", repo_full_name=full, pr_number=number)
    db.add(sub)
    db.flush()
    if check:
        refresh(db, sub)
    return sub


def refresh(db: Session, sub: Submission) -> None:
    """Read the PR's state and feedback from GitHub. Errors are stored on the row, not raised."""
    gh = GitHub(github_settings.token(db))
    owner, repo = sub.repo_full_name.split("/")
    n = sub.pr_number
    sub.last_checked_at = datetime.now(timezone.utc)
    try:
        pr = gh.pull(owner, repo, n)
        author = (pr.get("user") or {}).get("login")
        parts: list[str] = []
        for r in gh.json("GET", f"/repos/{owner}/{repo}/pulls/{n}/reviews"):
            if (r.get("user") or {}).get("login") != author and (r.get("body") or r.get("state") not in ("COMMENTED", None)):
                parts.append(f"**{r['user']['login']}** ({r['state'].lower().replace('_', ' ')}): {r.get('body') or ''}".strip())
        for c in gh.json("GET", f"/repos/{owner}/{repo}/pulls/{n}/comments"):
            if (c.get("user") or {}).get("login") != author:
                parts.append(f"**{c['user']['login']}** on `{c.get('path')}:{c.get('line') or c.get('original_line')}`: {c.get('body')}")
        for c in gh.json("GET", f"/repos/{owner}/{repo}/issues/{n}/comments"):
            if (c.get("user") or {}).get("login") != author:
                parts.append(f"**{c['user']['login']}**: {c.get('body')}")
    except GitHubError as e:
        sub.check_error = str(e)
        return
    sub.check_error = None
    feedback = "\n\n".join(parts)[:MAX_FEEDBACK_CHARS]
    new_status = (SubmissionStatus.merged if pr.get("merged") else SubmissionStatus.closed
                  if pr["state"] == "closed" else SubmissionStatus.open).value
    changed = new_status != sub.status or len(parts) != sub.feedback_count
    sub.pr_title = pr.get("title", sub.pr_title)
    sub.head_repo = ((pr.get("head") or {}).get("repo") or {}).get("full_name")
    sub.head_branch = (pr.get("head") or {}).get("ref")
    sub.feedback, sub.feedback_count = feedback, len(parts)
    if new_status != sub.status:
        sub.status = new_status
        if new_status != "open":
            sub.decided_at = datetime.now(timezone.utc)
    if changed:
        sub.has_update = True


def check_due(db: Session) -> int:
    """Hourly: check open PRs (up to 10 per tick). Guarded by an advisory lock so only one process does it."""
    if not db.scalar(text("SELECT pg_try_advisory_xact_lock(:i)"), {"i": LOCK_ID}):
        return 0
    cutoff = datetime.now(timezone.utc) - CHECK_EVERY
    q = (select(Submission).where(Submission.status == "open")
         .where((Submission.last_checked_at.is_(None)) | (Submission.last_checked_at < cutoff))
         .order_by(Submission.last_checked_at.asc().nulls_first()).limit(MAX_CHECKS_PER_TICK))
    subs = list(db.scalars(q))
    for s in subs:
        refresh(db, s)
    db.commit()
    return len(subs)
