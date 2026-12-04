from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import activity, security
from ..database import get_db
from ..deps import require_admin
from ..models import Role, User
from ..schemas import UserCreate, UserUpdate
from .serializers import user_out

router = APIRouter(prefix="/users", tags=["users"])


def _get(db: Session, id_: int) -> User:
    u = db.get(User, id_)
    if not u:
        raise HTTPException(404, "User not found")
    return u


@router.get("")
def list_users(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return [user_out(u) for u in db.scalars(select(User).order_by(User.id))]


@router.post("", status_code=201)
def create_user(body: UserCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "A user with that email already exists.")
    problem = security.check_password_rules(body.password)
    if problem:
        raise HTTPException(400, problem)
    u = User(email=email, full_name=body.full_name.strip(), password_hash=security.hash_password(body.password), role=Role.user.value)
    db.add(u)
    db.flush()
    activity.record(db, admin, "user_created", f"Added user {u.email}", "user", u.id)
    db.commit()
    return user_out(u)


@router.patch("/{user_id}")
def update_user(user_id: int, body: UserUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _get(db, user_id)
    if body.full_name is not None:
        u.full_name = body.full_name.strip()
    if body.is_active is not None and body.is_active != u.is_active:
        if u.role == Role.admin.value and not body.is_active:
            raise HTTPException(400, "The admin cannot be deactivated.")
        u.is_active = body.is_active
        if not body.is_active:
            u.session_version += 1
        activity.record(db, admin, "user_activated" if body.is_active else "user_deactivated",
                        f"{'Activated' if body.is_active else 'Deactivated'} {u.email}", "user", u.id)
    if body.password:
        problem = security.check_password_rules(body.password)
        if problem:
            raise HTTPException(400, problem)
        u.password_hash = security.hash_password(body.password)
        u.session_version += 1
        activity.record(db, admin, "user_password_reset", f"Reset the password of {u.email}", "user", u.id)
    if body.unlock:
        u.locked_until, u.failed_logins = None, 0
        activity.record(db, admin, "user_unlocked", f"Unlocked {u.email}", "user", u.id)
    db.commit()
    return user_out(u)


@router.delete("/{user_id}", status_code=204)
def delete_user(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _get(db, user_id)
    if u.role == Role.admin.value:
        raise HTTPException(400, "The admin cannot be deleted.")
    activity.record(db, admin, "user_deleted", f"Deleted user {u.email}", "user", u.id)
    db.delete(u)
    db.commit()
    return Response(status_code=204)
