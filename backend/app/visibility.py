"""What normal users may not see: the repository's identity, GitHub links and money amounts (hidden on the server)."""
import re

HIDDEN = "[hidden]"

_GITHUB_URL = re.compile(r"(?:https?://)?(?:www\.)?github\.com/[^\s)\]>\"'`]*", re.IGNORECASE)

_MONEY = re.compile(
    r"(?:[$€£¥₹]\s?(?:\d{2,}|\d[,.]\d)[\d,.]*(?:\s?[kKmM]\b)?|[$€£¥₹]\s?\d\s?[kKmM]\b"
    r"|\b\d[\d,.]*\s?(?:[kK]\s?)?(?:USD|EUR|GBP|INR|USDC|dollars?|bucks)\b)",
    re.IGNORECASE,
)

_REPO_PATH = re.compile(r"^(?:https?://)?(?:www\.)?[^/\s]+/([^/\s]+)/([^/\s?#]+)")


class Redactor:
    """Rewrites free text for a normal user: GitHub links, the repository's own name and money amounts."""

    def __init__(self, admin: bool, repo_urls: list[str] | None = None):
        self.admin = admin
        self.names: list[str] = []
        for u in repo_urls or []:
            m = _REPO_PATH.match(u or "")
            if m:
                repo = re.sub(r"\.git$", "", m.group(2))
                self.names += [f"{m.group(1)}/{repo}"]

    def text(self, s: str | None) -> str | None:
        if s is None or self.admin:
            return s
        s = _GITHUB_URL.sub(HIDDEN, s)
        for n in self.names:
            s = re.sub(re.escape(n), HIDDEN, s, flags=re.IGNORECASE)
        return _MONEY.sub(HIDDEN, s)


def repo_label(repo_id: int | None) -> str:
    return f"Repository #{repo_id}" if repo_id is not None else "Repository"
