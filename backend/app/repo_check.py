"""Is a suggested link really a public repository? Checked before it is saved, so the admin only gets real ones."""
import re
import subprocess
from urllib.parse import urlsplit

from . import github_settings
from .github_client import GitHub, GitHubError
from .repo_url import UnsafeURL, check_url

TIMEOUT = 20


class CheckFailed(ValueError):
    """The link is not a public repository (message is shown to the user)."""


class CheckUnavailable(RuntimeError):
    """GitHub could not be reached or rate-limits: nothing is saved unchecked (HTTP 503)."""


def check(url: str) -> tuple[str, dict]:
    """Returns (clean url, repo_info). A private repository gives the same answer as a missing one."""
    try:
        url = check_url(url)
    except UnsafeURL as e:
        raise CheckFailed(str(e))
    u = urlsplit(url)
    host = (u.hostname or "").lower()
    if host in ("github.com", "www.github.com"):
        parts = [p for p in u.path.split("/") if p]
        if len(parts) < 2:
            raise CheckFailed("That looks like a GitHub user or organization page. Link a repository.")
        owner, name = parts[0], re.sub(r"\.git$", "", parts[1])
        try:
            data = GitHub(github_settings.token()).repo(owner, name)
        except GitHubError as e:
            if e.status in (404, 403 if "rate" not in str(e).lower() else 0, 451):
                raise CheckFailed("That repository could not be found, or it is not public.")
            raise CheckUnavailable("GitHub could not be checked right now. Please try again later.")
        if data.get("private"):
            raise CheckFailed("That repository could not be found, or it is not public.")
        return f"https://github.com/{data['full_name']}", {
            "full_name": data["full_name"], "description": data.get("description") or "",
            "language": data.get("language"), "stars": data.get("stargazers_count", 0),
            "archived": bool(data.get("archived")), "fork": bool(data.get("fork"))}
    try:
        r = subprocess.run(["git", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "ls-remote",
                            "--heads", url], capture_output=True, text=True, timeout=TIMEOUT,
                           env={**__import__("os").environ, "GIT_TERMINAL_PROMPT": "0", "GIT_ASKPASS": "echo"})
    except subprocess.TimeoutExpired:
        raise CheckUnavailable("That host did not answer in time. Please try again later.")
    if r.returncode != 0:
        raise CheckFailed("That is not a public Git repository.")
    return url, {"full_name": u.path.strip("/")}
