"""All tables (typed SQLAlchemy 2 models). Schema changes go through Alembic only."""
import enum
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class Role(str, enum.Enum):
    admin = "admin"
    user = "user"


class ScanStatus(str, enum.Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"


class Severity(str, enum.Enum):
    critical = "critical"
    high = "high"
    medium = "medium"
    low = "low"
    info = "info"


class Kind(str, enum.Enum):
    bug = "bug"
    security = "security"


class ReviewStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    changes_requested = "changes_requested"
    rejected = "rejected"


class SubmissionStatus(str, enum.Enum):
    open = "open"
    merged = "merged"
    closed = "closed"


class TestRunStatus(str, enum.Enum):
    queued = "queued"
    running = "running"
    passed = "passed"
    failed = "failed"
    error = "error"
    unsupported = "unsupported"


class SuggestionStatus(str, enum.Enum):
    pending = "pending"
    accepted = "accepted"
    rejected = "rejected"


def _dt(**kw):
    return mapped_column(DateTime(timezone=True), **kw)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200), default="")
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default=Role.user.value)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = _dt(nullable=True)
    session_version: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = _dt(default=now)


class Repository(Base):
    __tablename__ = "repositories"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(300))
    url: Mapped[str] = mapped_column(String(1000))
    branch: Mapped[str | None] = mapped_column(String(200), nullable=True)
    source: Mapped[str] = mapped_column(String(20), default="manual")
    source_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = _dt(default=now)
    scans: Mapped[list["Scan"]] = relationship(back_populates="repository", cascade="all, delete-orphan",
                                               order_by="Scan.id.desc()")


class RepoSuggestion(Base):
    __tablename__ = "repo_suggestions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    url: Mapped[str] = mapped_column(String(1000))
    details: Mapped[str] = mapped_column(Text, default="")
    repo_info: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default=SuggestionStatus.pending.value)
    admin_note: Mapped[str] = mapped_column(Text, default="")
    repository_id: Mapped[int | None] = mapped_column(ForeignKey("repositories.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[datetime | None] = _dt(nullable=True)
    created_at: Mapped[datetime] = _dt(default=now)
    user: Mapped[User] = relationship()


class Scan(Base):
    __tablename__ = "scans"
    id: Mapped[int] = mapped_column(primary_key=True)
    requested_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    repository_id: Mapped[int | None] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default=ScanStatus.queued.value)
    demo: Mapped[bool] = mapped_column(Boolean, default=False)
    auto: Mapped[bool] = mapped_column(Boolean, default=False)
    focus: Mapped[str | None] = mapped_column(Text, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    warning: Mapped[str | None] = mapped_column(Text, nullable=True)
    log: Mapped[str] = mapped_column(Text, default="")
    checkpoint: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = _dt(default=now)
    finished_at: Mapped[datetime | None] = _dt(nullable=True)
    repository: Mapped[Repository | None] = relationship(back_populates="scans")
    requested_by: Mapped[User | None] = relationship()
    findings: Mapped[list["Finding"]] = relationship(back_populates="scan", cascade="all, delete-orphan",
                                                     foreign_keys="Finding.scan_id", order_by="Finding.id")


class Finding(Base):
    __tablename__ = "findings"
    id: Mapped[int] = mapped_column(primary_key=True)
    scan_id: Mapped[int] = mapped_column(ForeignKey("scans.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    severity: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(500))
    file_path: Mapped[str] = mapped_column(String(1000), default="")
    line: Mapped[int | None] = mapped_column(Integer, nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
    evidence: Mapped[str] = mapped_column(Text, default="")
    verifier_notes: Mapped[str] = mapped_column(Text, default="")
    fix_explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    fix_diff: Mapped[str | None] = mapped_column(Text, nullable=True)
    fix_running: Mapped[bool] = mapped_column(Boolean, default=False)
    previous_finding_id: Mapped[int | None] = mapped_column(ForeignKey("findings.id", ondelete="SET NULL"), nullable=True)
    dismissed_at: Mapped[datetime | None] = _dt(nullable=True)
    dismissed_reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = _dt(default=now)
    scan: Mapped[Scan] = relationship(back_populates="findings", foreign_keys=[scan_id])
    fix_versions: Mapped[list["FixVersion"]] = relationship(back_populates="finding", cascade="all, delete-orphan",
                                                            order_by="FixVersion.number")
    reviews: Mapped[list["FixReview"]] = relationship(back_populates="finding", cascade="all, delete-orphan",
                                                      order_by="FixReview.id")
    submissions: Mapped[list["Submission"]] = relationship(back_populates="finding", cascade="all, delete-orphan",
                                                           order_by="Submission.id")
    test_runs: Mapped[list["TestRun"]] = relationship(back_populates="finding", cascade="all, delete-orphan",
                                                      order_by="TestRun.id")


class FixVersion(Base):
    __tablename__ = "fix_versions"
    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    explanation: Mapped[str] = mapped_column(Text, default="")
    diff: Mapped[str] = mapped_column(Text, default="")
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    test_stages: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = _dt(default=now)
    finding: Mapped[Finding] = relationship(back_populates="fix_versions")


class FixReview(Base):
    __tablename__ = "fix_reviews"
    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True)
    fix_version_id: Mapped[int | None] = mapped_column(ForeignKey("fix_versions.id", ondelete="SET NULL"), nullable=True)
    submitted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    status: Mapped[str] = mapped_column(String(30), default=ReviewStatus.pending.value)
    user_note: Mapped[str] = mapped_column(Text, default="")
    admin_note: Mapped[str] = mapped_column(Text, default="")
    reviewed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewed_at: Mapped[datetime | None] = _dt(nullable=True)
    admin_seen: Mapped[bool] = mapped_column(Boolean, default=False)
    user_has_update: Mapped[bool] = mapped_column(Boolean, default=False)
    queued_at: Mapped[datetime | None] = _dt(nullable=True)
    steps_done: Mapped[list] = mapped_column(JSON, default=list)
    sent_at: Mapped[datetime | None] = _dt(nullable=True)
    agent_status: Mapped[str] = mapped_column(String(20), default="")
    agent_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    agent_log: Mapped[str] = mapped_column(Text, default="")
    fork_repo: Mapped[str | None] = mapped_column(String(300), nullable=True)
    branch: Mapped[str | None] = mapped_column(String(300), nullable=True)
    base_branch: Mapped[str | None] = mapped_column(String(300), nullable=True)
    head_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    tested_at: Mapped[datetime | None] = _dt(nullable=True)
    testing_notes: Mapped[str] = mapped_column(Text, default="")
    pr_title: Mapped[str] = mapped_column(String(300), default="")
    pr_body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = _dt(default=now)
    finding: Mapped[Finding] = relationship(back_populates="reviews")
    fix_version: Mapped[FixVersion | None] = relationship()
    submitted_by: Mapped[User | None] = relationship(foreign_keys=[submitted_by_id])


class Submission(Base):
    __tablename__ = "submissions"
    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True)
    fix_version_id: Mapped[int | None] = mapped_column(ForeignKey("fix_versions.id", ondelete="SET NULL"), nullable=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    pr_url: Mapped[str] = mapped_column(String(500))
    repo_full_name: Mapped[str] = mapped_column(String(300), default="")
    pr_number: Mapped[int] = mapped_column(Integer, default=0)
    pr_title: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(20), default=SubmissionStatus.open.value)
    feedback: Mapped[str] = mapped_column(Text, default="")
    feedback_count: Mapped[int] = mapped_column(Integer, default=0)
    has_update: Mapped[bool] = mapped_column(Boolean, default=False)
    last_checked_at: Mapped[datetime | None] = _dt(nullable=True)
    check_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = _dt(nullable=True)
    created_at: Mapped[datetime] = _dt(default=now)
    head_repo: Mapped[str | None] = mapped_column(String(300), nullable=True)
    head_branch: Mapped[str | None] = mapped_column(String(300), nullable=True)
    agent_status: Mapped[str] = mapped_column(String(20), default="")
    agent_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    agent_log: Mapped[str] = mapped_column(Text, default="")
    test_branch: Mapped[str | None] = mapped_column(String(300), nullable=True)
    test_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    test_fix_version_id: Mapped[int | None] = mapped_column(ForeignKey("fix_versions.id", ondelete="SET NULL"), nullable=True)
    revising: Mapped[bool] = mapped_column(Boolean, default=False)
    finding: Mapped[Finding] = relationship(back_populates="submissions")
    fix_version: Mapped[FixVersion | None] = relationship(foreign_keys=[fix_version_id])
    test_fix_version: Mapped[FixVersion | None] = relationship(foreign_keys=[test_fix_version_id])


class TestRun(Base):
    __test__ = False
    __tablename__ = "test_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    finding_id: Mapped[int] = mapped_column(ForeignKey("findings.id", ondelete="CASCADE"), index=True)
    fix_version_id: Mapped[int | None] = mapped_column(ForeignKey("fix_versions.id", ondelete="SET NULL"), nullable=True)
    requested_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default=TestRunStatus.queued.value)
    step: Mapped[str] = mapped_column(String(200), default="")
    project: Mapped[str | None] = mapped_column(String(50), nullable=True)
    before: Mapped[str | None] = mapped_column(String(20), nullable=True)
    after: Mapped[str | None] = mapped_column(String(20), nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    output: Mapped[str] = mapped_column(Text, default="")
    stages: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = _dt(default=now)
    finished_at: Mapped[datetime | None] = _dt(nullable=True)
    finding: Mapped[Finding] = relationship(back_populates="test_runs")
    fix_version: Mapped[FixVersion | None] = relationship()


class MaintenanceTarget(Base):
    __tablename__ = "maintenance_targets"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(300))
    url: Mapped[str] = mapped_column(String(1000))
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_merge: Mapped[bool] = mapped_column(Boolean, default=True)
    verify_preview: Mapped[bool] = mapped_column(Boolean, default=True)
    rollback_on_failure: Mapped[bool] = mapped_column(Boolean, default=True)
    checks_total: Mapped[int] = mapped_column(Integer, default=0)
    checks_failed: Mapped[int] = mapped_column(Integer, default=0)
    interval_minutes: Mapped[int] = mapped_column(Integer, default=5)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    ingest_token: Mapped[str] = mapped_column(String(100), default="")
    notify_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    recent_log: Mapped[str | None] = mapped_column(Text, nullable=True)
    recent_log_at: Mapped[datetime | None] = _dt(nullable=True)
    last_check_at: Mapped[datetime | None] = _dt(nullable=True)
    last_ok_at: Mapped[datetime | None] = _dt(nullable=True)
    fail_streak: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = _dt(default=now)
    repository: Mapped[Repository] = relationship()
    events: Mapped[list["MaintenanceEvent"]] = relationship(back_populates="target", cascade="all, delete-orphan",
                                                            order_by="MaintenanceEvent.id")


class MaintenanceEvent(Base):
    __tablename__ = "maintenance_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    target_id: Mapped[int] = mapped_column(ForeignKey("maintenance_targets.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = _dt(default=now)
    kind: Mapped[str] = mapped_column(String(30))
    message: Mapped[str] = mapped_column(Text, default="")
    scan_id: Mapped[int | None] = mapped_column(ForeignKey("scans.id", ondelete="SET NULL"), nullable=True)
    pr_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    commit_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    target: Mapped[MaintenanceTarget] = relationship(back_populates="events")


class AIUsage(Base):
    __tablename__ = "ai_usage"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    provider: Mapped[str] = mapped_column(String(30))
    model: Mapped[str] = mapped_column(String(120))
    agent: Mapped[str] = mapped_column(String(60), default="")
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    scan_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    finding_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = _dt(default=now, index=True)


class GitHubSettings(Base):
    __tablename__ = "github_settings"
    id: Mapped[int] = mapped_column(primary_key=True)
    token_encrypted: Mapped[str] = mapped_column(Text, default="")
    token_hint: Mapped[str] = mapped_column(String(20), default="")
    login: Mapped[str] = mapped_column(String(100), default="")
    author_name: Mapped[str] = mapped_column(String(200), default="")
    author_email: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime | None] = _dt(nullable=True)


class ActivityEvent(Base):
    __tablename__ = "activity_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = _dt(default=now, index=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    actor_label: Mapped[str] = mapped_column(String(300), default="")
    action: Mapped[str] = mapped_column(String(60), index=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    target_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    target_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
