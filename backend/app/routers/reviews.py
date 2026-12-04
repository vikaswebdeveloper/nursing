"""Fixes submitted to the admin, the review queue, and the Publisher buttons in 'To send'."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import access, github_settings, jobs, publisher, sending
from ..database import get_db
from ..deps import get_current_user, is_admin, require_admin
from ..github_client import GitHubError
from ..models import FixReview, ReviewStatus, Submission, SubmissionStatus, User
from ..schemas import DecisionIn, PrTextIn, ReviewCreate, ReviseIn, StepsIn, TestedIn
from .serializers import SEND_STEPS, MANUAL_STEPS, review_out

router = APIRouter(tags=["reviews"])
OPEN = (ReviewStatus.pending, ReviewStatus.approved)


def _visible(db: Session, user: User, rid: int) -> FixReview:
    r = access.get_review(db, rid)
    if not is_admin(user) and r.submitted_by_id != user.id:
        raise HTTPException(404, "Review not found")
    return r


@router.post("/findings/{fid}/reviews", status_code=201)
def submit(fid: int, body: ReviewCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    v = next((x for x in f.fix_versions if x.number == body.fix_version), None) if body.fix_version else (f.fix_versions[-1] if f.fix_versions else None)
    if not v:
        raise HTTPException(400, "There is no fix to submit yet.")
    if any(r.status in [s.value for s in OPEN] and r.finding_id == fid for r in f.reviews):
        raise HTTPException(409, "This fix is already with the admin.")
    r = FixReview(finding_id=fid, fix_version_id=v.id, submitted_by_id=user.id, user_note=body.note.strip())
    db.add(r)
    db.commit()
    return review_out(r, user)


@router.get("/reviews")
def list_reviews(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = select(FixReview).order_by(FixReview.id.desc())
    if not is_admin(user):
        q = q.where(FixReview.submitted_by_id == user.id)
    return [review_out(r, user) for r in db.scalars(q)]


@router.post("/reviews/mark-seen", status_code=204)
def mark_seen(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    for r in db.scalars(select(FixReview)):
        if is_admin(user):
            r.admin_seen = True
        elif r.submitted_by_id == user.id:
            r.user_has_update = False
    db.commit()
    return Response(status_code=204)


@router.get("/reviews/{rid}")
def get_review(rid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return review_out(_visible(db, rid=rid, user=user), user)


@router.delete("/reviews/{rid}", status_code=204)
def withdraw(rid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = _visible(db, user, rid)
    if r.status != ReviewStatus.pending.value and not is_admin(user):
        raise HTTPException(400, "Only a waiting fix can be withdrawn.")
    db.delete(r)
    db.commit()
    return Response(status_code=204)


@router.post("/reviews/{rid}/decision")
def decide(rid: int, body: DecisionIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    status = {"approve": ReviewStatus.approved, "reject": ReviewStatus.rejected,
              "request_changes": ReviewStatus.changes_requested}.get(body.action)
    if not status:
        raise HTTPException(400, "Unknown action.")
    if status != ReviewStatus.approved and not body.note.strip():
        raise HTTPException(400, "A note is required.")
    r.status, r.admin_note = status.value, body.note.strip()
    r.reviewed_by_id, r.reviewed_at = admin.id, datetime.now(timezone.utc)
    r.admin_seen, r.user_has_update = True, True
    db.commit()
    return review_out(r, admin)


@router.post("/reviews/{rid}/revise")
def revise(rid: int, body: ReviseIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = _visible(db, user, rid)
    if r.status != ReviewStatus.changes_requested.value:
        raise HTTPException(400, "Changes were not requested for this fix.")
    f = r.finding
    f.fix_running = True
    db.commit()
    feedback = "\n\n".join(x for x in [r.admin_note, body.notes.strip()] if x)
    jobs.start_fix(f.id, feedback, r.fix_version.number if r.fix_version else None)
    db.refresh(r)
    return review_out(r, user)


@router.post("/reviews/{rid}/queue")
def queue(rid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    if r.status != ReviewStatus.approved.value:
        raise HTTPException(400, "Only an approved fix can be sent to the repository owner.")
    r.queued_at = r.queued_at or datetime.now(timezone.utc)
    db.commit()
    return review_out(r, admin)


@router.delete("/reviews/{rid}/queue")
def unqueue(rid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    r.queued_at = None
    db.commit()
    return review_out(r, admin)


@router.put("/reviews/{rid}/steps")
def save_steps(rid: int, body: StepsIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    r.steps_done = sorted({n for n in body.done if n in MANUAL_STEPS and 1 <= n <= SEND_STEPS})
    db.commit()
    return review_out(r, admin)


# ---- the Publisher ----
def _need_token(db: Session) -> str:
    t = github_settings.token(db)
    if not t:
        raise HTTPException(400, "Add a GitHub token first (Admin menu, GitHub token).")
    return t


def _idle(r: FixReview) -> None:
    if r.agent_status:
        raise HTTPException(409, "A step is already running.")


@router.post("/reviews/{rid}/publish/branch")
def publish_branch(rid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    _need_token(db)
    _idle(r)
    if r.status != ReviewStatus.approved.value:
        raise HTTPException(400, "Approve the fix first.")
    r.agent_status, r.agent_error = "pushing", None
    db.commit()
    jobs.start_publisher(sending.prepare_branch, rid)
    db.refresh(r)
    return review_out(r, admin)


@router.post("/reviews/{rid}/publish/tested")
def publish_tested(rid: int, body: TestedIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    if body.tested:
        if not r.head_sha:
            raise HTTPException(400, "Push the fix to a branch first.")
        if not body.notes.strip():
            raise HTTPException(400, "Write how you tested it.")
        r.tested_at, r.testing_notes = datetime.now(timezone.utc), body.notes.strip()
    else:
        r.tested_at = None
    db.commit()
    return review_out(r, admin)


@router.post("/reviews/{rid}/publish/write-text")
def write_text(rid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    _idle(r)
    if not r.tested_at:
        raise HTTPException(400, "Test the fix first.")
    r.agent_status, r.agent_error = "writing", None
    db.commit()
    jobs.start_publisher(sending.write_pr_text, rid)
    db.refresh(r)
    return review_out(r, admin)


@router.put("/reviews/{rid}/publish/text")
def save_text(rid: int, body: PrTextIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    r.pr_title, r.pr_body = body.title.strip(), body.body.strip()
    db.commit()
    return review_out(r, admin)


@router.post("/reviews/{rid}/publish/open")
def publish_open(rid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = access.get_review(db, rid)
    _need_token(db)
    if not (r.head_sha and r.tested_at and r.pr_title and r.pr_body):
        raise HTTPException(400, "Finish steps 2 to 4 first.")
    try:
        sending.open_pr(rid, admin.id)
    except (publisher.PublishError, GitHubError) as e:
        raise HTTPException(400, str(e))
    db.expire_all()
    return review_out(access.get_review(db, rid), admin)
