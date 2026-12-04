"""Admin-only pages: GitHub token, AI usage, activity log; and notifications."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import activity, github_settings, usage
from ..database import get_db
from ..deps import get_current_user, is_admin, require_admin
from ..github_client import GitHub, GitHubError
from ..models import FixReview, RepoSuggestion, Submission, User
from ..schemas import GitHubSettingsIn

router = APIRouter(tags=["admin"])


def _settings_out(db: Session) -> dict:
    row = github_settings.row(db)
    tok, unreadable = github_settings.saved_token(db)
    src = github_settings.source(db)
    in_use = tok or github_settings.token(db)
    check = github_settings.check_token(in_use) if in_use else None
    return {"source": src, "token_hint": row.token_hint, "unreadable": unreadable, "author_name": row.author_name,
            "author_email": row.author_email, "updated_at": row.updated_at, "check": check}


@router.get("/github/account")
def account(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = github_settings.token(db)
    if not t:
        return {"configured": False, "login": None, "error": None}
    try:
        return {"configured": True, "login": GitHub(t).user()["login"], "error": None}
    except GitHubError as e:
        return {"configured": True, "login": None, "error": str(e)}


@router.get("/settings/github")
def get_settings(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    out = _settings_out(db)
    db.commit()
    return out


@router.put("/settings/github")
def put_settings(body: GitHubSettingsIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = github_settings.row(db)
    row.author_name, row.author_email = body.author_name.strip(), body.author_email.strip()
    if body.remove_token:
        github_settings.clear_token(db)
        activity.record(db, admin, "github_token_cleared", "Removed the GitHub token", "github", 1)
    elif body.token and body.token.strip():
        try:
            github_settings.set_token(db, body.token.strip())
        except GitHubError as e:
            db.rollback()
            raise HTTPException(400, str(e))
        activity.record(db, admin, "github_token_set", "Saved a new GitHub token", "github", 1)
    db.commit()
    return _settings_out(db)


@router.get("/usage")
def get_usage(period: str = "7d", admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return usage.summary(db, period)


@router.get("/activity")
def get_activity(limit: int = 50, offset: int = 0, category: str | None = None, admin: User = Depends(require_admin),
                 db: Session = Depends(get_db)):
    return activity.feed(db, limit, offset, category)


@router.get("/notifications")
def notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if is_admin(user):
        reviews = db.scalar(select(func.count()).select_from(FixReview).where(FixReview.status == "pending")) or 0
        subs = db.scalar(select(func.count()).select_from(Submission).where(Submission.has_update.is_(True))) or 0
        sugg = db.scalar(select(func.count()).select_from(RepoSuggestion).where(RepoSuggestion.status == "pending")) or 0
        return {"reviews": reviews, "submissions": subs, "suggestions": sugg, "total": reviews + subs + sugg}
    n = db.scalar(select(func.count()).select_from(FixReview).where(FixReview.submitted_by_id == user.id,
                                                                    FixReview.user_has_update.is_(True))) or 0
    return {"reviews": n, "submissions": 0, "total": n}
