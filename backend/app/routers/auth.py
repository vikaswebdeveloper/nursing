from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import activity, security
from ..database import get_db
from ..deps import get_current_user
from ..models import User
from ..schemas import LoginIn, MeUpdate
from .serializers import user_out

router = APIRouter(tags=["auth"])
MAX_FAILED_LOGINS = 5
LOCK_MINUTES = 15
BAD = "Wrong email or password."


@router.post("/auth/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    now = datetime.now(timezone.utc)
    if user and user.locked_until and user.locked_until > now:  # checked before the password, so guessing can't go on
        mins = int((user.locked_until - now).total_seconds() // 60) + 1
        raise HTTPException(429, f"This account is locked for {mins} more minutes after too many wrong passwords.")
    ok = security.verify_password(body.password, user.password_hash if user else None)
    if not user or not ok or not user.is_active:
        if user and not ok:
            user.failed_logins += 1
            if user.failed_logins >= MAX_FAILED_LOGINS:
                user.locked_until = now + timedelta(minutes=LOCK_MINUTES)
                user.failed_logins = 0
                activity.record(db, user, "login_locked", f"{user.email} was locked after too many wrong passwords", "user", user.id)
            db.commit()
        raise HTTPException(401, BAD)
    user.failed_logins, user.locked_until = 0, None
    user.session_version += 1  # one session per account
    activity.record(db, user, "login", f"{user.full_name or user.email} signed in", "user", user.id)
    db.commit()
    return {"access_token": security.create_token(user.id, user.session_version), "token_type": "bearer"}


@router.post("/auth/logout", status_code=204)
def logout(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.session_version += 1
    activity.record(db, user, "logout", f"{user.full_name or user.email} signed out", "user", user.id)
    db.commit()
    return Response(status_code=204)


@router.get("/auth/me")
def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.patch("/auth/me")
def update_me(body: MeUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    token = None
    if body.full_name is not None:
        user.full_name = body.full_name.strip()
    if body.new_password:
        if not body.current_password or not security.verify_password(body.current_password, user.password_hash):
            raise HTTPException(400, "The current password is not right.")
        problem = security.check_password_rules(body.new_password)
        if problem:
            raise HTTPException(400, problem)
        user.password_hash = security.hash_password(body.new_password)
        user.session_version += 1  # ends every other session
        activity.record(db, user, "password_changed", f"{user.full_name or user.email} changed their password", "user", user.id)
        db.flush()
        token = security.create_token(user.id, user.session_version)
    db.commit()
    return user_out(user) | {"access_token": token}
