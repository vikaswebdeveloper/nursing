"""Settings from the environment, the root .env and backend/.env."""
import hashlib
from pathlib import Path

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent

GROQ_AGENT_KEYS = {
    "Bug Hunter": "groq_key_bug_hunter",
    "Security Auditor": "groq_key_security_auditor",
    "Verifier": "groq_key_verifier",
    "Fixer": "groq_key_fixer",
    "Tester": "groq_key_tester",
    "PR Writer": "groq_key_pr_writer",
    "Triage": "groq_key_triage",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(ROOT_DIR / ".env", BACKEND_DIR / ".env"), extra="ignore", env_file_encoding="utf-8"
    )

    database_url: str = "postgresql+psycopg://nursing:nursing@127.0.0.1:5434/nursing"
    test_database_url: str = ""
    jwt_secret: str = ""
    jwt_expire_minutes: int = 720
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:8080"]

    groq_api_key: str = ""
    groq_key_bug_hunter: str = ""
    groq_key_security_auditor: str = ""
    groq_key_verifier: str = ""
    groq_key_fixer: str = ""
    groq_key_tester: str = ""
    groq_key_pr_writer: str = ""
    groq_key_triage: str = ""
    anthropic_api_key: str = ""
    llm_provider: str = ""
    demo_mode: bool | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_models: str = "openai/gpt-oss-120b"
    claude_model: str = "claude-opus-5-5"
    agent_effort: str = "high"
    agent_max_iterations: int = 40
    groq_max_iterations: int = 40
    github_token: str = ""

    scanners_enabled: bool = True
    scanner_timeout_seconds: int = 300
    sandbox_enabled: bool = True
    workspace_dir: str = ""

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = Field("", validation_alias=AliasChoices("SMTP_FROM", "MAIL_FROM"))
    smtp_from_name: str = "Nursing"
    smtp_starttls: bool = True

    @field_validator("jwt_secret")
    @classmethod
    def _secret(cls, v: str) -> str:
        if v and len(v) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return v

    @property
    def provider(self) -> str:
        if self.demo_mode:
            return "demo"
        if self.llm_provider in ("groq", "anthropic", "demo"):
            return self.llm_provider
        if self.groq_api_key:
            return "groq"
        if self.anthropic_api_key:
            return "anthropic"
        return "demo"

    @property
    def is_demo(self) -> bool:
        return self.provider == "demo"

    @property
    def notifications_enabled(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)

    def groq_key_for(self, agent: str) -> str:
        attr = GROQ_AGENT_KEYS.get(agent)
        return (getattr(self, attr) if attr else "") or self.groq_api_key

    def groq_model_chain(self) -> list[str]:
        extra = [m.strip() for m in self.groq_models.split(",") if m.strip()]
        chain = [self.groq_model] + [m for m in extra if m != self.groq_model]
        return chain

    @property
    def workspace_path(self) -> Path:
        return Path(self.workspace_dir) if self.workspace_dir else Path.home() / ".cache" / "bughunter" / "workspace"

    def require_secret(self) -> str:
        if len(self.jwt_secret) < 32:
            raise RuntimeError("JWT_SECRET must be set to at least 32 characters (run: python -m app.cli init-env)")
        return self.jwt_secret

    def fernet_key_material(self) -> bytes:
        return hashlib.sha256(b"nursing-github-token" + self.require_secret().encode()).digest()


settings = Settings()
