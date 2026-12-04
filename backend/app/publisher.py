"""The Publisher: plain code (not an AI) that does the GitHub work as the owner of the admin's token.

The token reaches git only through environment variables (an Authorization header for github.com), never
on the command line or in a URL, and is removed from any error text. Git hooks are off and only https is allowed.
It never overwrites a branch (adds -2, -3...) and never force-pushes.
"""
import base64
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Callable

from .github_client import GitHub, GitHubError, parse_repo_url, redact

GITHUB_REPO_RE = re.compile(r"^https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", re.IGNORECASE)
BRANCH_RE = re.compile(r"^[\w][\w./-]{0,200}$")
MAX_LOG_CHARS = 20_000
ALLOWED_PROTOCOLS: tuple[str, ...] = ("https",)


class PublishError(Exception):
    pass


def _env(token: str, author: tuple[str, str] | None = None) -> dict:
    basic = base64.b64encode(f"x-access-token:{token}".encode()).decode()
    env = dict(os.environ)
    env.update({
        "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_COUNT": "2",
        "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader", "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {basic}",
        "GIT_CONFIG_KEY_1": "core.hooksPath", "GIT_CONFIG_VALUE_1": os.devnull,
    })
    if author:
        env.update(GIT_AUTHOR_NAME=author[0], GIT_AUTHOR_EMAIL=author[1], GIT_COMMITTER_NAME=author[0],
                   GIT_COMMITTER_EMAIL=author[1])
    return env


def _git(args: list[str], cwd: Path | None, token: str, author=None, input_: str | None = None,
         log: Callable[[str], None] | None = None) -> str:
    cmd = ["git", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", *args]
    shown = redact("git " + " ".join(args[:3]), token)
    try:
        r = subprocess.run(cmd, cwd=cwd, env=_env(token, author), input=input_, capture_output=True, text=True,
                           timeout=300)
    except subprocess.TimeoutExpired:
        raise PublishError(f"{shown} timed out")
    if r.returncode != 0:
        err = redact((r.stderr or r.stdout).strip().splitlines()[-1] if (r.stderr or r.stdout).strip() else "failed", token)
        raise PublishError(f"{shown} failed: {err}")
    if log:
        log(shown)
    return r.stdout.strip()


def _slug(text: str, kind: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:50] or "fix"
    return f"{'security' if kind == 'security' else 'fix'}/{s}"


def _unique_branch(token: str, repo: str, wanted: str) -> str:
    name, n = wanted, 1
    while True:
        out = _git(["ls-remote", "--heads", f"https://github.com/{repo}.git", name], None, token)
        if not out:
            return name
        n += 1
        name = f"{wanted}-{n}"


def _ensure_fork(gh: GitHub, owner: str, name: str, me: str, log) -> str:
    if owner.lower() == me.lower():
        log("This is your own repository, no fork needed.")
        return f"{owner}/{name}"
    try:
        gh.repo(me, name)
        log("Reusing your existing fork.")
    except GitHubError as e:
        if e.status != 404:
            raise
        gh.request("POST", f"/repos/{owner}/{name}/forks", json={})
        log("Forking the repository...")
        for _ in range(30):
            time.sleep(2)
            try:
                gh.repo(me, name)
                break
            except GitHubError:
                continue
        else:
            raise PublishError("GitHub is still creating the fork. Click the button again in a minute.")
    return f"{me}/{name}"


def prepare_branch(token: str, upstream_url: str, base_hint: str | None, title: str, kind: str, diff: str,
                   author: tuple[str, str], log: Callable[[str], None]) -> dict:
    """Fork (if needed), clone, create a branch, apply the fix, commit and push. No pull request is opened."""
    parsed = parse_repo_url(upstream_url)
    if not parsed:
        raise PublishError("Only github.com repositories can be sent from here.")
    owner, name = parsed
    gh = GitHub(token)
    me = gh.user()["login"]
    up = gh.repo(owner, name)
    base = base_hint or up["default_branch"]
    fork = _ensure_fork(gh, owner, name, me, log)
    if fork.split("/")[0].lower() != owner.lower():
        try:
            gh.request("POST", f"/repos/{fork}/merge-upstream", json={"branch": base})
            log("Synced the fork with the original.")
        except GitHubError:
            log("Could not sync the fork (continuing).")
    work = Path(tempfile.mkdtemp(prefix="publish-"))
    try:
        _git(["clone", "--depth", "1", "--branch", base, f"https://github.com/{fork}.git", str(work / "r")], None, token, log=log)
        repo = work / "r"
        branch = _unique_branch(token, fork, _slug(title, kind))
        _git(["checkout", "-b", branch], repo, token, log=log)
        try:
            _git(["apply", "--whitespace=nowarn", "-"], repo, token, input_=diff, log=log)
        except PublishError:
            raise PublishError("The fix no longer applies to the latest code. Scan again for a fresh fix.")
        _git(["add", "-A"], repo, token)
        _git(["commit", "-m", title[:72]], repo, token, author=author, log=log)
        sha = _git(["rev-parse", "HEAD"], repo, token)
        _git(["push", "origin", branch], repo, token, log=log)
        log(f"Pushed branch {branch}.")
        return {"fork_repo": fork, "branch": branch, "base_branch": base, "head_sha": sha,
                "upstream": f"{owner}/{name}"}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def open_pull_request(token: str, upstream: str, fork_repo: str, branch: str, base: str, title: str, body: str) -> dict:
    gh = GitHub(token)
    head = f"{fork_repo.split('/')[0]}:{branch}"
    try:
        pr = gh.json("POST", f"/repos/{upstream}/pulls", json={"title": title[:250], "head": head, "base": base,
                                                               "body": body, "maintainer_can_modify": True})
    except GitHubError as e:
        if e.status == 422:
            existing = gh.json("GET", f"/repos/{upstream}/pulls", params={"head": head, "state": "open"})
            if existing:
                pr = existing[0]
            else:
                raise
        else:
            raise
    return {"url": pr["html_url"], "number": pr["number"], "title": pr["title"]}


def merge_pull_request(token: str, owner: str, repo: str, number: int) -> str:
    """Squash-merge. GitHub enforces branch protection, so this only works once required checks pass."""
    r = GitHub(token).json("PUT", f"/repos/{owner}/{repo}/pulls/{number}/merge", json={"merge_method": "squash"})
    return r.get("sha", "")


def preview_status(token: str, owner: str, repo: str, number: int) -> dict:
    """The PR's preview deployment (Vercel/Render): {"state": none|pending|failure|success, "url": str|None}."""
    gh = GitHub(token)
    pr = gh.pull(owner, repo, number)
    sha = pr["head"]["sha"]
    deps = gh.json("GET", f"/repos/{owner}/{repo}/deployments", params={"sha": sha, "per_page": 5})
    if not deps:
        return {"state": "none", "url": None}
    sts = gh.json("GET", f"/repos/{owner}/{repo}/deployments/{deps[0]['id']}/statuses", params={"per_page": 1})
    if not sts:
        return {"state": "pending", "url": None}
    s = sts[0]
    state = {"success": "success", "inactive": "success", "failure": "failure", "error": "failure"}.get(s["state"], "pending")
    return {"state": state, "url": s.get("environment_url") or s.get("target_url")}


def revert_commit(token: str, upstream: str, sha: str, base: str | None, author: tuple[str, str],
                  log: Callable[[str], None]) -> dict:
    """Revert a merged fix on the operator's own repository: revert branch, pull request, merge."""
    owner, name = upstream.split("/")
    gh = GitHub(token)
    base = base or gh.repo(owner, name)["default_branch"]
    work = Path(tempfile.mkdtemp(prefix="revert-"))
    try:
        _git(["clone", "--depth", "50", "--branch", base, f"https://github.com/{upstream}.git", str(work / "r")], None, token, log=log)
        repo = work / "r"
        branch = _unique_branch(token, upstream, f"nursing/revert-{sha[:7]}")
        _git(["checkout", "-b", branch], repo, token)
        _git(["revert", "--no-edit", sha], repo, token, author=author, log=log)
        _git(["push", "origin", branch], repo, token, log=log)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    pr = open_pull_request(token, upstream, upstream, branch, base, f"Revert {sha[:7]} (Nursing)",
                           "Reverting an automatic fix that did not restore the site.")
    merged = merge_pull_request(token, owner, name, pr["number"])
    return {"url": pr["url"], "sha": merged}


def push_revision(token: str, head_repo: str, head_branch: str, old_diff: str, new_diff: str, number: int,
                  author: tuple[str, str], log: Callable[[str], None]) -> dict:
    """Undo the old fix version on the PR's branch, apply the new one and push to <branch>-vN-test."""
    work = Path(tempfile.mkdtemp(prefix="revise-"))
    try:
        _git(["clone", "--depth", "20", "--branch", head_branch, f"https://github.com/{head_repo}.git", str(work / "r")], None, token, log=log)
        repo = work / "r"
        test_branch = _unique_branch(token, head_repo, f"{head_branch}-v{number}-test")
        _git(["checkout", "-b", test_branch], repo, token)
        if old_diff:
            _git(["apply", "-R", "--whitespace=nowarn", "-"], repo, token, input_=old_diff, log=log)
        _git(["apply", "--whitespace=nowarn", "-"], repo, token, input_=new_diff, log=log)
        _git(["add", "-A"], repo, token)
        _git(["commit", "-m", f"Address review feedback (fix v{number})"], repo, token, author=author, log=log)
        sha = _git(["rev-parse", "HEAD"], repo, token)
        _git(["push", "origin", test_branch], repo, token, log=log)
        return {"test_branch": test_branch, "test_sha": sha}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def fast_forward(token: str, head_repo: str, head_branch: str, sha: str) -> None:
    """Fast-forward only (force=false), so commits pushed by hand are never lost."""
    GitHub(token).request("PATCH", f"/repos/{head_repo}/git/refs/heads/{head_branch}", json={"sha": sha, "force": False})


def delete_branch(token: str, repo: str, branch: str) -> None:
    try:
        GitHub(token).request("DELETE", f"/repos/{repo}/git/refs/heads/{branch}")
    except GitHubError as e:
        if e.status not in (404, 422):
            raise
