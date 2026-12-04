"""The GitHub token saved on the website (encrypted with a key from JWT_SECRET), and token checks."""
import base64
from datetime import datetime, timezone

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.orm import Session

from .config import settings
from .github_client import GitHub, GitHubError
from .models import GitHubSettings


def _fernet() -> Fernet:
    return Fernet(base64.urlsafe_b64encode(settings.fernet_key_material()))


def row(db: Session) -> GitHubSettings:
    r = db.get(GitHubSettings, 1)
    if not r:
        r = GitHubSettings(id=1)
        db.add(r)
        db.flush()
    return r


def saved_token(db: Session) -> tuple[str | None, bool]:
    """(token, unreadable). unreadable=True when a saved token can't be decrypted (JWT_SECRET changed)."""
    r = db.get(GitHubSettings, 1)
    if not r or not r.token_encrypted:
        return None, False
    try:
        return _fernet().decrypt(r.token_encrypted.encode()).decode(), False
    except InvalidToken:
        return None, True


def token(db: Session | None = None) -> str | None:
    """The saved token wins; otherwise GITHUB_TOKEN from .env."""
    from .database import SessionLocal

    if db is None:
        with SessionLocal() as s:
            return token(s)
    t, _ = saved_token(db)
    return t or settings.github_token or None


def source(db: Session) -> str:
    t, _ = saved_token(db)
    return "website" if t else ("env" if settings.github_token else "none")


def set_token(db: Session, value: str) -> dict:
    """Check with GitHub, then store encrypted. Raises GitHubError if GitHub refuses the token."""
    check = check_token(value)
    if not check["ok"]:
        raise GitHubError(check["error"] or "GitHub did not accept that token.")
    r = row(db)
    r.token_encrypted = _fernet().encrypt(value.encode()).decode()
    r.token_hint = "…" + value[-4:]
    r.login = check["login"] or ""
    r.updated_at = datetime.now(timezone.utc)
    return check


def clear_token(db: Session) -> None:
    r = row(db)
    r.token_encrypted, r.token_hint, r.login = "", "", ""
    r.updated_at = datetime.now(timezone.utc)


def check_token(value: str | None) -> dict:
    if not value:
        return {"ok": False, "login": None, "kind": "none", "scopes": None, "warning": None, "error": "No token set."}
    try:
        resp = GitHub(value).request("GET", "/user")
    except GitHubError as e:
        return {"ok": False, "login": None, "kind": "unknown", "scopes": None, "warning": None, "error": str(e)}
    hdr = resp.headers.get("x-oauth-scopes")
    scopes = [s.strip() for s in hdr.split(",") if s.strip()] if hdr is not None else None
    classic = hdr is not None
    kind = "classic" if classic else "fine-grained"
    warning = None
    if classic and not ({"public_repo", "repo"} & set(scopes or [])):
        warning = "This classic token has no public_repo scope, so it can't fork, push or open pull requests."
    elif not classic:
        warning = "Fine-grained tokens often can't open pull requests on repositories you don't own."
    return {"ok": True, "login": resp.json().get("login"), "kind": kind, "scopes": scopes, "warning": warning,
            "error": None}


def author(db: Session, login: str | None = None) -> tuple[str, str]:
    r = db.get(GitHubSettings, 1)
    name = (r.author_name if r else "") or login or (r.login if r else "") or "Nursing"
    email = (r.author_email if r else "") or f"{login or (r.login if r else 'nursing')}@users.noreply.github.com"
    return name, email
