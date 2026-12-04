"""Monitoring (admin only): watched sites, health checks, history, one-click revert, and the log-ingest endpoint."""
import secrets

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import access, activity, maintenance
from ..database import get_db
from ..deps import require_admin
from ..models import MaintenanceTarget, Repository, User
from ..repo_url import UnsafeURL, check_url, normalise, repo_name
from ..schemas import LogIn, TargetCreate, TargetPatch
from .serializers import target_detail, target_out

router = APIRouter(prefix="/maintenance", tags=["maintenance"])


def _site_url(url: str) -> str:
    u = (url or "").strip()
    if not (u.startswith("http://") or u.startswith("https://")) or len(u) > 1000 or any(c.isspace() for c in u):
        raise HTTPException(400, "The site address must start with http:// or https://")
    return u


@router.get("")
def list_targets(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return [target_out(t) for t in db.scalars(select(MaintenanceTarget).order_by(MaintenanceTarget.id))]


@router.post("", status_code=201)
def add_target(body: TargetCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    url = _site_url(body.url)
    try:
        repo_url = check_url(body.repo_url)
    except UnsafeURL as e:
        raise HTTPException(400, str(e))
    repo = next((r for r in db.scalars(select(Repository)) if normalise(r.url) == normalise(repo_url)), None)
    if not repo:
        repo = Repository(owner_id=admin.id, name=repo_name(repo_url), url=repo_url)
        db.add(repo)
        db.flush()
    t = MaintenanceTarget(owner_id=admin.id, name=body.name.strip(), url=url, repository_id=repo.id,
                          interval_minutes=body.interval_minutes, auto_merge=body.auto_merge,
                          verify_preview=body.verify_preview, rollback_on_failure=body.rollback_on_failure,
                          notify_email=(body.notify_email or "").strip() or None, ingest_token=maintenance.new_token())
    db.add(t)
    db.flush()
    activity.record(db, admin, "target_created", f"Started watching {t.name}", "target", t.id)
    db.commit()
    return target_out(t)


@router.get("/{tid}")
def get_target(tid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return target_detail(access.get_target(db, tid))


@router.patch("/{tid}")
def patch_target(tid: int, body: TargetPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = access.get_target(db, tid)
    if body.enabled is not None and body.enabled != t.enabled:
        t.enabled = body.enabled
        activity.record(db, admin, "target_enabled" if body.enabled else "target_disabled",
                        f"{'Resumed' if body.enabled else 'Paused'} watching {t.name}", "target", t.id)
    for f in ("auto_merge", "verify_preview", "rollback_on_failure", "interval_minutes"):
        v = getattr(body, f)
        if v is not None:
            setattr(t, f, v)
    if body.clear_notify_email:
        t.notify_email = None
    elif body.notify_email is not None:
        t.notify_email = body.notify_email.strip() or None
    db.commit()
    return target_out(t)


@router.delete("/{tid}", status_code=204)
def delete_target(tid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = access.get_target(db, tid)
    activity.record(db, admin, "target_deleted", f"Stopped watching {t.name}", "target", t.id)
    db.delete(t)
    db.commit()
    return Response(status_code=204)


@router.post("/{tid}/check")
def check_now(tid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = access.get_target(db, tid)
    maintenance.check(db, t, manual=True)
    db.refresh(t)
    return target_detail(t)


@router.post("/{tid}/events/{eid}/revert")
def revert(tid: int, eid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = access.get_target(db, tid)
    try:
        maintenance.revert_event(db, t, eid)
    except ValueError as e:
        raise HTTPException(400, str(e))
    db.refresh(t)
    return target_detail(t)


@router.post("/{tid}/logs", status_code=202)
def ingest(tid: int, body: LogIn, x_ingest_token: str | None = Header(None), db: Session = Depends(get_db)):
    """Machine to machine: the watched site posts its backend error logs, authed by its ingest token (not a login)."""
    t = db.get(MaintenanceTarget, tid)
    if not t or not x_ingest_token or not secrets.compare_digest(t.ingest_token or "", x_ingest_token):
        raise HTTPException(401, "Invalid ingest token")
    if not t.enabled:
        return {"accepted": False}
    maintenance.ingest_log(db, t, body.level, body.message, body.stack, body.url)
    return {"accepted": True}
