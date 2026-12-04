from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from .. import access, jobs, report, sandbox, submissions
from ..config import settings
from ..database import get_db
from ..deps import get_current_user, is_admin, require_admin
from ..models import FixReview, ReviewStatus, User
from ..schemas import DismissIn, SendOwnIn, SubmissionCreate
from .serializers import finding_out, review_out, submission_out

router = APIRouter(tags=["findings"])


@router.get("/findings/{fid}")
def get_finding(fid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return finding_out(access.get_finding(db, fid), user)


@router.post("/findings/{fid}/fix")
def request_fix(fid: int, regenerate: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    if f.fix_running:
        raise HTTPException(409, "A fix is already being written.")
    if f.fix_versions and not regenerate:
        return finding_out(f, user)
    f.fix_running = True
    db.commit()
    jobs.start_fix(fid)
    db.refresh(f)
    return finding_out(f, user)


@router.post("/findings/{fid}/add-test")
def add_test(fid: int, version: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    if not any(v.number == version for v in f.fix_versions):
        raise HTTPException(404, "That fix version does not exist.")
    if f.fix_running:
        raise HTTPException(409, "Something is already running for this finding.")
    f.fix_running = True
    db.commit()
    jobs.start_add_test(fid, version)
    db.refresh(f)
    return finding_out(f, user)


@router.post("/findings/{fid}/test-runs")
def run_tests(fid: int, version: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    v = next((x for x in f.fix_versions if x.number == version), None)
    if not v:
        raise HTTPException(404, "That fix version does not exist.")
    if not settings.sandbox_enabled:
        raise HTTPException(400, "The test sandbox is turned off on this server.")
    run_id = jobs.new_test_run(fid, v.id, user.id)
    jobs.start_test_run(run_id)
    db.expire_all()
    return finding_out(access.get_finding(db, fid), user)


@router.post("/findings/{fid}/dismiss")
def dismiss(fid: int, body: DismissIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    f.dismissed_at, f.dismissed_reason = datetime.now(timezone.utc), body.reason.strip()
    db.commit()
    return finding_out(f, admin)


@router.delete("/findings/{fid}/dismiss")
def restore(fid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    f.dismissed_at, f.dismissed_reason = None, ""
    db.commit()
    return finding_out(f, admin)


@router.get("/findings/{fid}/report")
def get_report(fid: int, format: str = "json", version: int | None = None, user: User = Depends(get_current_user),
               db: Session = Depends(get_db)):
    r = report.build(access.get_finding(db, fid), is_admin(user), version)
    if format == "md":
        return PlainTextResponse(report.markdown(r), headers={"Content-Disposition": f'attachment; filename="finding-{fid}.md"'})
    return r


# ---- admin: tracked pull requests and sending to the owner ----
@router.get("/findings/{fid}/submission-kit")
def kit(fid: int, version: int | None = None, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    v = next((x for x in f.fix_versions if x.number == version), None) if version else (f.fix_versions[-1] if f.fix_versions else None)
    if not v:
        raise HTTPException(404, "No fix yet.")
    from ..agents import pr_writer
    from ..publisher import _slug

    title, body = pr_writer.template(f, "")
    return {"fix_version": v.number, "repo_url": f.scan.repository.url if f.scan.repository else "", "issue_number": None,
            "issue_url": None, "branch": _slug(f.title, f.kind), "patch_filename": f"finding-{f.id}-v{v.number}.patch",
            "patch": v.diff, "commit_message": title, "pr_title": title, "pr_body": body}


@router.post("/findings/{fid}/submissions", status_code=201)
def add_submission(fid: int, body: SubmissionCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = access.get_finding(db, fid)
    v = next((x for x in f.fix_versions if x.number == body.fix_version), None) if body.fix_version else (f.fix_versions[-1] if f.fix_versions else None)
    try:
        s = submissions.track(db, f, body.pr_url, admin.id, v)
    except submissions.SubmissionError as e:
        raise HTTPException(400, str(e))
    db.commit()
    return submission_out(s)


@router.post("/findings/{fid}/send-to-owner", status_code=201)
def send_to_owner(fid: int, body: SendOwnIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """The admin's own fix goes straight into To send (no review)."""
    f = access.get_finding(db, fid)
    v = next((x for x in f.fix_versions if x.number == body.fix_version), None)
    if not v:
        raise HTTPException(404, "That fix version does not exist.")
    if any(r.status in ("pending", "approved") and r.fix_version_id == v.id for r in f.reviews):
        raise HTTPException(409, "That fix is already with the review queue.")
    now = datetime.now(timezone.utc)
    r = FixReview(finding_id=fid, fix_version_id=v.id, submitted_by_id=admin.id, status=ReviewStatus.approved.value,
                  reviewed_by_id=admin.id, reviewed_at=now, queued_at=now, admin_seen=True)
    db.add(r)
    db.commit()
    return review_out(r, admin)
