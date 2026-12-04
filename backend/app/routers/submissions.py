from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import access, github_settings, jobs, publisher, sending, submissions
from ..database import get_db
from ..deps import require_admin
from ..github_client import GitHubError
from ..models import Submission, User
from ..schemas import PushVersionIn, ReviseIn, SubmissionPatch
from .serializers import submission_out

router = APIRouter(prefix="/submissions", tags=["submissions"])


@router.get("")
def list_all(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return [submission_out(s) for s in db.scalars(select(Submission).order_by(Submission.id.desc()))]


@router.get("/updates")
def updates(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return {"count": db.scalar(select(func.count()).select_from(Submission).where(Submission.has_update.is_(True))) or 0}


@router.post("/mark-seen", status_code=204)
def mark_seen(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    for s in db.scalars(select(Submission).where(Submission.has_update.is_(True))):
        s.has_update = False
    db.commit()
    return Response(status_code=204)


@router.post("/{sid}/check")
def check(sid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = access.get_submission(db, sid)
    submissions.refresh(db, s)
    db.commit()
    return submission_out(s)


@router.post("/{sid}/revise")
def revise(sid: int, body: ReviseIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = access.get_submission(db, sid)
    f = s.finding
    if f.fix_running:
        raise HTTPException(409, "A fix is already being written.")
    f.fix_running, s.revising, s.has_update = True, True, False
    db.commit()
    feedback = "\n\n".join(x for x in [s.feedback, body.notes.strip()] if x)
    jobs.start_fix(f.id, feedback, s.fix_version.number if s.fix_version else None)
    db.refresh(s)
    return submission_out(s)


@router.patch("/{sid}")
def patch(sid: int, body: SubmissionPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = access.get_submission(db, sid)
    v = next((x for x in s.finding.fix_versions if x.number == body.fix_version), None)
    if not v:
        raise HTTPException(404, "That fix version does not exist.")
    s.fix_version_id, s.revising = v.id, False
    db.commit()
    return submission_out(s)


@router.delete("/{sid}", status_code=204)
def stop_tracking(sid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    db.delete(access.get_submission(db, sid))  # never changes anything on GitHub
    db.commit()
    return Response(status_code=204)


@router.post("/{sid}/push-version")
def push_version(sid: int, body: PushVersionIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = access.get_submission(db, sid)
    if not github_settings.token(db):
        raise HTTPException(400, "Add a GitHub token first.")
    if s.agent_status:
        raise HTTPException(409, "A step is already running.")
    s.agent_status, s.agent_error = "pushing", None
    db.commit()
    jobs.start_publisher(sending.push_version, sid, body.fix_version)
    db.refresh(s)
    return submission_out(s)


@router.delete("/{sid}/push-version")
def discard(sid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = access.get_submission(db, sid)
    token = github_settings.token(db)
    if s.test_branch and token and s.head_repo:
        try:
            publisher.delete_branch(token, s.head_repo, s.test_branch)
        except GitHubError as e:
            raise HTTPException(400, str(e))
    s.test_branch = s.test_sha = s.test_fix_version_id = None
    db.commit()
    return submission_out(s)


@router.post("/{sid}/update-pr")
def update_pr(sid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = access.get_submission(db, sid)
    token = github_settings.token(db)
    if not (token and s.test_branch and s.test_sha and s.head_repo and s.head_branch):
        raise HTTPException(400, "Push a revised version to a test branch first.")
    try:
        publisher.fast_forward(token, s.head_repo, s.head_branch, s.test_sha)
        publisher.delete_branch(token, s.head_repo, s.test_branch)
    except GitHubError as e:
        raise HTTPException(400, str(e))
    s.fix_version_id, s.test_branch, s.test_sha, s.test_fix_version_id = s.test_fix_version_id, None, None, None
    s.revising = False
    db.commit()
    return submission_out(s)
