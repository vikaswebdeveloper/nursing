"""App-wide activity (audit) log: who did what, when. No IP address or device is stored."""
import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import ActivityEvent, User

log = logging.getLogger(__name__)

CATEGORIES = {
    "auth": ("login", "logout", "login_locked", "password_changed"),
    "users": ("user_created", "user_deactivated", "user_activated", "user_password_reset", "user_unlocked",
              "user_deleted"),
    "monitoring": ("target_created", "target_enabled", "target_disabled", "target_deleted"),
    "fixes": ("fix_merged", "fix_rolled_back", "fix_held"),
    "github": ("github_token_set", "github_token_cleared"),
}


def record(db: Session, actor: User | None, action: str, summary: str, target_type: str | None = None,
           target_id: int | None = None) -> None:
    """Adds a row to the caller's session (committed with the caller's change). Never raises."""
    try:
        label = (actor.full_name or actor.email) if actor else "Nursing (automatic)"
        db.add(ActivityEvent(actor_id=actor.id if actor else None, actor_label=label, action=action,
                             summary=summary, target_type=target_type, target_id=target_id))
    except Exception:
        log.warning("could not record activity", exc_info=True)


def feed(db: Session, limit: int = 50, offset: int = 0, category: str | None = None) -> dict:
    q = select(ActivityEvent)
    c = select(func.count()).select_from(ActivityEvent)
    if category in CATEGORIES:
        q = q.where(ActivityEvent.action.in_(CATEGORIES[category]))
        c = c.where(ActivityEvent.action.in_(CATEGORIES[category]))
    q = q.order_by(ActivityEvent.created_at.desc(), ActivityEvent.id.desc()).limit(max(1, min(limit, 200))).offset(max(0, offset))
    return {"items": list(db.scalars(q)), "total": db.scalar(c) or 0}
