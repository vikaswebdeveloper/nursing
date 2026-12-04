import asyncio

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from . import security, usage
from .database import SessionLocal, get_db
from .models import Role, User


def _load(token: str) -> User | None:
    decoded = security.decode_token(token)
    if not decoded:
        return None
    uid, sv = decoded
    with SessionLocal() as db:
        user = db.get(User, uid)
        if not user or not user.is_active or user.session_version != sv:
            return None
        db.expunge(user)
        return user


def bearer(request: Request) -> str | None:
    h = request.headers.get("authorization", "")
    return h[7:].strip() if h.lower().startswith("bearer ") else None


async def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """Async on purpose: act_as() must be set on the request's own context (sync deps run on a copy)."""
    token = bearer(request)
    if not token:
        raise HTTPException(401, "Not signed in")
    user = await asyncio.to_thread(_load, token)
    if not user:
        raise HTTPException(401, "Your session ended: this account logged in somewhere else, or was changed.")
    user = db.merge(user, load=False)
    usage.act_as(user.id)
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != Role.admin.value:
        raise HTTPException(403, "Admin only")
    return user


def is_admin(user: User) -> bool:
    return user.role == Role.admin.value
