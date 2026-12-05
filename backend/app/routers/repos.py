"""Repositories, scans and repository suggestions."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import access, jobs, repo_check
from ..database import get_db
from ..deps import get_current_user, is_admin, require_admin
from ..models import Repository, RepoSuggestion, Scan, ScanStatus, SuggestionStatus, User
from ..repo_url import UnsafeURL, check_url, normalise, repo_name
from ..schemas import NoteIn, RepoCreate, SuggestIn
from ..visibility import Redactor, repo_label
from .serializers import repo_out, scan_out, scan_summary

router = APIRouter(tags=["repos"])
MAX_ACTIVE_SCANS_PER_USER = 2
MAX_PENDING_PER_USER = 10


@router.get("/repos")
def list_repos(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [repo_out(r, user) for r in db.scalars(select(Repository).order_by(Repository.id))]


@router.post("/repos", status_code=201)
def add_repo(body: RepoCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        url = check_url(body.url)
    except UnsafeURL as e:
        raise HTTPException(400, str(e))
    if any(normalise(r.url) == normalise(url) for r in db.scalars(select(Repository))):
        raise HTTPException(409, "That repository is already added.")
    r = Repository(owner_id=admin.id, name=(body.name or repo_name(url)).strip(), url=url,
                   branch=(body.branch or "").strip() or None)
    db.add(r)
    db.commit()
    return repo_out(r, admin)


@router.get("/repos/{repo_id}")
def get_repo(repo_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return repo_out(access.get_repo(db, repo_id), user)


@router.delete("/repos/{repo_id}", status_code=204)
def delete_repo(repo_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    db.delete(access.get_repo(db, repo_id))
    db.commit()
    return Response(status_code=204)


@router.get("/repos/{repo_id}/scans")
def repo_scans(repo_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [scan_summary(s) for s in access.get_repo(db, repo_id).scans]


@router.post("/repos/{repo_id}/scans", status_code=201)
def start_scan(repo_id: int, auto: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    repo = access.get_repo(db, repo_id)
    if db.scalar(select(Scan.id).where(Scan.repository_id == repo.id, Scan.status.in_([ScanStatus.queued.value, ScanStatus.running.value])).limit(1)) is not None:
        raise HTTPException(409, "A scan is already running on this repository. Wait for it to finish.")
    if not is_admin(user):
        active = db.scalar(select(func.count()).select_from(Scan).where(
            Scan.requested_by_id == user.id, Scan.status.in_([ScanStatus.queued.value, ScanStatus.running.value])))
        if (active or 0) >= MAX_ACTIVE_SCANS_PER_USER:
            raise HTTPException(429, f"You can have at most {MAX_ACTIVE_SCANS_PER_USER} scans running at once.")
    scan = Scan(repository_id=repo.id, requested_by_id=user.id, auto=auto)
    db.add(scan)
    db.commit()
    jobs.start_scan(scan.id, auto=auto)
    return scan_summary(scan)


@router.get("/scans")
def list_scans(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    admin = is_admin(user)
    out = []
    for s in db.scalars(select(Scan).order_by(Scan.id.desc()).limit(200)):
        repo = s.repository
        if admin:
            who = f"{s.requested_by.full_name} ({s.requested_by.email})" if s.requested_by else "Nursing (automatic)"
        elif s.requested_by_id == user.id:
            who = "You"
        else:
            who = (s.requested_by.full_name or "Someone") if s.requested_by else "Nursing"
        out.append({"id": s.id, "status": s.status, "demo": s.demo, "target_type": "repository",
                    "target_id": s.repository_id or 0, "target_name": (repo.name if admin and repo else repo_label(s.repository_id)),
                    "target_url": repo.url if admin and repo else None, "started_by": who,
                    "finding_count": len(s.findings), "created_at": s.created_at})
    return out


@router.get("/scans/{scan_id}")
def get_scan(scan_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return scan_out(access.get_scan(db, scan_id), user)


@router.post("/scans/{scan_id}/resume")
def resume_scan(scan_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = access.get_scan(db, scan_id)
    if s.status != ScanStatus.failed.value or not s.checkpoint:
        raise HTTPException(400, "This scan cannot be resumed.")
    if not is_admin(user) and s.requested_by_id != user.id:
        raise HTTPException(403, "Only the person who started the scan can resume it.")
    s.status, s.error = ScanStatus.queued.value, None
    db.commit()
    jobs.start_scan(s.id, auto=s.auto, resume=True)
    return scan_out(s, user)


# ---- suggestions ----
def _sug_out(s: RepoSuggestion, user: User, db: Session) -> dict:
    admin = is_admin(user)
    red = Redactor(admin)
    out = {"id": s.id, "url": s.url, "details": s.details, "repo_info": s.repo_info or {}, "status": s.status,
           "admin_note": s.admin_note, "created_at": s.created_at, "decided_at": s.decided_at,
           "repository_id": s.repository_id if admin else None,
           "suggested_by": (s.user.full_name or s.user.email) if admin else None,
           "already_added": admin and any(normalise(r.url) == normalise(s.url) for r in db.scalars(select(Repository)))}
    _ = red
    return out


@router.get("/repo-suggestions")
def list_suggestions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = select(RepoSuggestion).order_by(RepoSuggestion.id.desc())
    if not is_admin(user):
        q = q.where(RepoSuggestion.user_id == user.id)
    return [_sug_out(s, user, db) for s in db.scalars(q)]


@router.post("/repo-suggestions", status_code=201)
def suggest(body: SuggestIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pending = list(db.scalars(select(RepoSuggestion).where(RepoSuggestion.user_id == user.id,
                                                          RepoSuggestion.status == SuggestionStatus.pending.value)))
    if len(pending) >= MAX_PENDING_PER_USER:
        raise HTTPException(429, f"You can have at most {MAX_PENDING_PER_USER} suggestions waiting.")
    try:
        check_url(body.url)
    except UnsafeURL as e:
        raise HTTPException(400, str(e))
    if any(normalise(p.url) == normalise(body.url) for p in pending):
        raise HTTPException(409, "You already suggested that repository and it is waiting.")
    try:  # the check runs after the limits, so refused requests don't cost GitHub calls
        url, info = repo_check.check(body.url)
    except repo_check.CheckFailed as e:
        raise HTTPException(400, str(e))
    except repo_check.CheckUnavailable as e:
        raise HTTPException(503, str(e))
    s = RepoSuggestion(user_id=user.id, url=url, details=body.details.strip(), repo_info=info)
    db.add(s)
    db.commit()
    return _sug_out(s, user, db)


@router.delete("/repo-suggestions/{sid}", status_code=204)
def take_back(sid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(RepoSuggestion, sid)
    if not s or s.user_id != user.id or s.status != SuggestionStatus.pending.value:
        raise HTTPException(404, "Suggestion not found")
    db.delete(s)
    db.commit()
    return Response(status_code=204)


@router.post("/repo-suggestions/{sid}/accept")
def accept(sid: int, body: NoteIn | None = None, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = db.get(RepoSuggestion, sid)
    if not s or s.status != SuggestionStatus.pending.value:
        raise HTTPException(404, "Suggestion not found")
    repo = next((r for r in db.scalars(select(Repository)) if normalise(r.url) == normalise(s.url)), None)
    if not repo:
        repo = Repository(owner_id=admin.id, name=repo_name(s.url), url=s.url, source="suggestion",
                          source_detail=s.details or None)
        db.add(repo)
        db.flush()
    s.status, s.repository_id, s.decided_at = SuggestionStatus.accepted.value, repo.id, datetime.now(timezone.utc)
    s.admin_note = (body.note if body else "") or ""
    db.commit()
    return _sug_out(s, admin, db)


@router.post("/repo-suggestions/{sid}/reject")
def reject(sid: int, body: NoteIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = db.get(RepoSuggestion, sid)
    if not s or s.status != SuggestionStatus.pending.value:
        raise HTTPException(404, "Suggestion not found")
    if not body.note.strip():
        raise HTTPException(400, "A reason is required.")
    s.status, s.admin_note, s.decided_at = SuggestionStatus.rejected.value, body.note.strip(), datetime.now(timezone.utc)
    db.commit()
    return _sug_out(s, admin, db)
