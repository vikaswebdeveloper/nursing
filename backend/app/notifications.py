"""Owner email alerts over SMTP (credentials only in .env). Best effort: a mail failure never breaks anything."""
import logging
import smtplib
from email.message import EmailMessage

from sqlalchemy.orm import Session

from .config import settings
from .models import MaintenanceTarget, User

log = logging.getLogger(__name__)

SUBJECTS = {
    "down": "{name} is down",
    "fix_opened": "A fix for {name} was opened",
    "fix_merged": "A fix for {name} was merged and is deploying",
    "recovered": "{name} is back up",
    "needs_owner": "{name} needs you",
    "paused": "Automatic fixing for {name} is paused",
    "held": "A fix for {name} is waiting for your review",
    "rolled_back": "A fix for {name} was rolled back",
}


def recipient(db: Session, target: MaintenanceTarget) -> str | None:
    if target.notify_email:
        return target.notify_email
    owner = db.get(User, target.owner_id)
    return owner.email if owner else None


def build(target: MaintenanceTarget, kind: str, detail: str, to: str, link: str | None = None) -> EmailMessage:
    from .maintenance import redact

    msg = EmailMessage()
    msg["Subject"] = SUBJECTS.get(kind, "{name}: update").format(name=target.name)
    msg["From"] = f"{settings.smtp_from_name} <{settings.smtp_from}>"
    msg["To"] = to
    body = f"{target.name} ({target.url})\n\n{redact(detail or '')}\n"
    if link:
        body += f"\n{link}\n"
    body += "\n- Nursing"
    msg.set_content(body)
    return msg


def send(msg: EmailMessage) -> None:
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
        if settings.smtp_starttls:
            s.starttls()
        if settings.smtp_user:
            s.login(settings.smtp_user, settings.smtp_password)
        s.send_message(msg)


def notify(db: Session, target: MaintenanceTarget, kind: str, detail: str = "", link: str | None = None) -> bool:
    if not settings.notifications_enabled:
        return False
    try:
        to = recipient(db, target)
        if not to:
            return False
        send(build(target, kind, detail, to, link))
        return True
    except Exception:
        log.warning("could not send %s email", kind, exc_info=True)
        return False
