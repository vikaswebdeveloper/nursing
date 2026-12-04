"""AI usage per person: who caused each AI request (context vars), recording, and the admin summary."""
import contextvars
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AIUsage, User

PERIODS = {"today": 1, "7d": 7, "30d": 30, "all": None}
_TOP_SERIES = 4

log = logging.getLogger(__name__)
_actor: contextvars.ContextVar[int | None] = contextvars.ContextVar("usage_actor", default=None)
_ctx: contextvars.ContextVar[dict] = contextvars.ContextVar("usage_ctx", default={})


def act_as(user_id: int | None) -> None:
    _actor.set(user_id)


def current_actor() -> int | None:
    return _actor.get()


def note(**kw) -> None:
    """Remember scan_id / finding_id / agent for the AI requests made next in this context."""
    _ctx.set({**_ctx.get(), **{k: v for k, v in kw.items() if v is not None}})


def current_agent() -> str:
    return _ctx.get().get("agent", "")


def record(provider: str, model: str, input_tokens: int, output_tokens: int, agent: str | None = None) -> None:
    """Best effort: a problem here is logged and never breaks the work."""
    try:
        from .database import SessionLocal

        c = _ctx.get()
        with SessionLocal() as db:
            db.add(AIUsage(user_id=_actor.get(), provider=provider, model=model or "unknown",
                           agent=agent or c.get("agent", ""), input_tokens=int(input_tokens or 0),
                           output_tokens=int(output_tokens or 0), scan_id=c.get("scan_id"),
                           finding_id=c.get("finding_id")))
            db.commit()
    except Exception:
        log.warning("could not record AI usage", exc_info=True)


def _row(name: str, rows: list[AIUsage]) -> dict:
    i = sum(r.input_tokens for r in rows)
    o = sum(r.output_tokens for r in rows)
    return {"name": name, "requests": len(rows), "input_tokens": i, "output_tokens": o, "total_tokens": i + o}


def summary(db: Session, period: str) -> dict:
    period = period if period in PERIODS else "7d"
    days = PERIODS[period]
    since = None
    now = datetime.now(timezone.utc)
    if days == 1:
        since = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif days:
        since = now - timedelta(days=days)
    q = select(AIUsage)
    if since:
        q = q.where(AIUsage.created_at >= since)
    rows = list(db.scalars(q))
    users = list(db.scalars(select(User).order_by(User.id)))

    people = []
    for u in users:
        mine = [r for r in rows if r.user_id == u.id]
        p = _row(u.full_name or u.email, mine)
        p.update(user_id=u.id, email=u.email, role=u.role,
                 last_used=max((r.created_at for r in mine), default=None))
        people.append(p)
    unknown = [r for r in rows if r.user_id is None]
    if unknown:
        p = _row("Automatic / removed accounts", unknown)
        p.update(user_id=None, email="", role="", last_used=max(r.created_at for r in unknown))
        people.append(p)
    people.sort(key=lambda p: -p["total_tokens"])

    def group(key):
        names = sorted({key(r) for r in rows})
        out = [_row(n or "unknown", [r for r in rows if key(r) == n]) for n in names]
        return sorted(out, key=lambda r: -r["total_tokens"])

    models = group(lambda r: r.model)
    agents = group(lambda r: r.agent)
    total = _row("total", rows)
    total.pop("name")

    unit = "hour" if days == 1 else "day"
    top = [m["name"] for m in models[:_TOP_SERIES]]
    series = top + (["Other"] if len(models) > _TOP_SERIES else [])
    buckets: dict[str, dict] = {}
    for r in rows:
        ts = r.created_at.astimezone(timezone.utc)
        ts = ts.replace(minute=0, second=0, microsecond=0)
        if unit == "day":
            ts = ts.replace(hour=0)
        b = buckets.setdefault(ts.isoformat(), {"iso": ts.isoformat(), "requests": 0, "total_tokens": 0,
                                                "tokens": {s: 0 for s in series}})
        n = r.input_tokens + r.output_tokens
        b["requests"] += 1
        b["total_tokens"] += n
        b["tokens"][r.model if r.model in top else "Other"] = b["tokens"].get(r.model if r.model in top else "Other", 0) + n
    points = [buckets[k] for k in sorted(buckets)]
    return {"period": period, "since": since, "total": total, "people": people, "models": models,
            "agents": agents, "series": {"unit": unit, "series": series, "points": points}}
