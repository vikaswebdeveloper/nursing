"""Thin GitHub REST client shared by settings, the Publisher, submissions and the monitoring engine."""
import re

import httpx

API = "https://api.github.com"


class GitHubError(Exception):
    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


class GitHub:
    def __init__(self, token: str | None):
        self.token = token or ""

    def request(self, method: str, path: str, **kw) -> httpx.Response:
        headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
                   "User-Agent": "nursing"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        try:
            r = httpx.request(method, API + path, headers=headers, timeout=30, **kw)
        except httpx.HTTPError as e:
            raise GitHubError(f"Could not reach GitHub: {e.__class__.__name__}")
        if r.status_code == 403 and r.headers.get("x-ratelimit-remaining") == "0":
            raise GitHubError("GitHub's rate limit is used up. Try again later.", 429)
        if r.status_code >= 400:
            try:
                msg = r.json().get("message", "")
            except ValueError:
                msg = ""
            raise GitHubError(redact(f"GitHub said {r.status_code}: {msg}", self.token), r.status_code)
        return r

    def json(self, method: str, path: str, **kw):
        return self.request(method, path, **kw).json()

    def user(self) -> dict:
        return self.json("GET", "/user")

    def repo(self, owner: str, name: str) -> dict:
        return self.json("GET", f"/repos/{owner}/{name}")

    def pull(self, owner: str, name: str, number: int) -> dict:
        return self.json("GET", f"/repos/{owner}/{name}/pulls/{number}")


def redact(text: str, token: str | None) -> str:
    if token:
        text = text.replace(token, "***")
    return re.sub(r"(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})", "***", text)


def parse_repo_url(url: str) -> tuple[str, str] | None:
    m = re.match(r"^https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", (url or "").strip(), re.IGNORECASE)
    return (m.group(1), m.group(2)) if m else None
