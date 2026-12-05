"""Request bodies."""
from pydantic import BaseModel, EmailStr, Field


class LoginIn(BaseModel):
    email: str
    password: str


class MeUpdate(BaseModel):
    full_name: str | None = Field(None, max_length=200)
    current_password: str | None = None
    new_password: str | None = None


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=200)
    password: str


class UserUpdate(BaseModel):
    full_name: str | None = Field(None, max_length=200)
    is_active: bool | None = None
    password: str | None = None
    unlock: bool | None = None


class RepoCreate(BaseModel):
    url: str
    name: str | None = None
    branch: str | None = None


class SuggestIn(BaseModel):
    url: str
    details: str = Field("", max_length=4000)


class NoteIn(BaseModel):
    note: str = Field("", max_length=4000)


class DismissIn(BaseModel):
    reason: str = Field("", max_length=2000)


class ReviewCreate(BaseModel):
    fix_version: int | None = None
    note: str = Field("", max_length=4000)


class DecisionIn(BaseModel):
    action: str
    note: str = Field("", max_length=4000)


class ReviseIn(BaseModel):
    notes: str = Field("", max_length=20000)


class StepsIn(BaseModel):
    done: list[int]


class TestedIn(BaseModel):
    tested: bool
    notes: str = Field("", max_length=4000)


class PrTextIn(BaseModel):
    title: str = Field(max_length=300)
    body: str = Field(max_length=60000)


class SendOwnIn(BaseModel):
    fix_version: int


class SubmissionCreate(BaseModel):
    pr_url: str
    fix_version: int | None = None


class SubmissionPatch(BaseModel):
    fix_version: int


class PushVersionIn(BaseModel):
    fix_version: int | None = None


class GitHubSettingsIn(BaseModel):
    token: str | None = None
    remove_token: bool = False
    author_name: str = Field("", max_length=200)
    author_email: str = Field("", max_length=255)


class TargetCreate(BaseModel):
    url: str
    repo_url: str
    name: str = Field(min_length=1, max_length=300)
    interval_minutes: int = Field(5, ge=1, le=1440)
    auto_merge: bool = True
    verify_preview: bool = True
    rollback_on_failure: bool = True
    notify_email: str | None = None


class TargetPatch(BaseModel):
    enabled: bool | None = None
    auto_merge: bool | None = None
    verify_preview: bool | None = None
    rollback_on_failure: bool | None = None
    interval_minutes: int | None = Field(None, ge=1, le=1440)
    notify_email: str | None = None
    clear_notify_email: bool = False
    name: str | None = Field(None, max_length=200)
    url: str | None = None
    repo_url: str | None = None
    repo_branch: str | None = Field(None, max_length=200)  # empty = the repository's default branch


class LogIn(BaseModel):
    level: str = "error"
    message: str = Field("", max_length=20000)
    stack: str = Field("", max_length=50000)
    url: str = Field("", max_length=2000)
