"""bcrypt passwords and JWT login tokens (one session per account via session_version)."""
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from .config import settings

ALGORITHM = "HS256"
MAX_PASSWORD_BYTES = 72
_DUMMY = bcrypt.hashpw(b"not-a-real-password", bcrypt.gensalt())


def check_password_rules(password: str) -> str | None:
    """Return a problem description, or None when the password is acceptable."""
    if len(password) < 8:
        return "Password must be at least 8 characters."
    if len(password.encode()) > MAX_PASSWORD_BYTES:
        return "Password is too long (72 bytes at most)."
    if len(set(password)) == 1:
        return "Password is too simple (one repeated character)."
    return None


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:MAX_PASSWORD_BYTES], bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str | None) -> bool:
    """Always runs one bcrypt check, so an unknown email takes as long as a wrong password."""
    target = hashed.encode() if hashed else _DUMMY
    try:
        ok = bcrypt.checkpw(password.encode()[:MAX_PASSWORD_BYTES], target)
    except ValueError:
        return False
    return ok and hashed is not None


def create_token(user_id: int, session_version: int) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.jwt_expire_minutes)
    return jwt.encode({"sub": str(user_id), "sv": session_version, "exp": exp}, settings.require_secret(),
                      algorithm=ALGORITHM)


def decode_token(token: str) -> tuple[int, int] | None:
    try:
        data = jwt.decode(token, settings.require_secret(), algorithms=[ALGORITHM],
                          options={"require": ["exp", "sub", "sv"]})
        return int(data["sub"]), int(data["sv"])
    except (jwt.PyJWTError, ValueError, KeyError):
        return None
