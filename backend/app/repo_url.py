"""Repository-URL safety: public HTTPS hosts only (no localhost, private IPs, internal names, logins, ports)."""
import ipaddress
import re
import socket
from urllib.parse import urlsplit

_LOCAL_NAMES = ("localhost", ".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet")


class UnsafeURL(ValueError):
    pass


def _bad_ip(ip: str) -> bool:
    a = ipaddress.ip_address(ip)
    return a.is_private or a.is_loopback or a.is_link_local or a.is_reserved or a.is_multicast or a.is_unspecified


def check_url(url: str, resolve: bool = False) -> str:
    """Return the cleaned URL or raise UnsafeURL. `resolve` also checks DNS answers (right before cloning)."""
    url = (url or "").strip()
    if len(url) > 500 or re.search(r"[\s\x00-\x1f]", url):
        raise UnsafeURL("That is not a valid repository link.")
    u = urlsplit(url)
    if u.scheme != "https":
        raise UnsafeURL("Only https:// repository links are allowed.")
    if u.username or u.password:
        raise UnsafeURL("Links with a login in them are not allowed.")
    try:
        port = u.port
    except ValueError:
        raise UnsafeURL("That is not a valid repository link.")
    if port not in (None, 443):
        raise UnsafeURL("Custom ports are not allowed.")
    host = (u.hostname or "").lower().rstrip(".")
    if not host or "." not in host and not re.fullmatch(r"[\da-f:.]+", host):
        raise UnsafeURL("The link must point to a public website.")
    if any(host == n.lstrip(".") or host.endswith(n) for n in _LOCAL_NAMES):
        raise UnsafeURL("Internal addresses are not allowed.")
    try:
        private = _bad_ip(host)
    except ValueError:  # not an IP address: a name
        private = False
    if private:
        raise UnsafeURL("Private network addresses are not allowed.")
    if resolve:
        try:
            infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
        except socket.gaierror:
            raise UnsafeURL("That host could not be found.")
        if any(_bad_ip(i[4][0]) for i in infos):
            raise UnsafeURL("That host points to a private network address.")
    return url


def repo_name(url: str) -> str:
    path = urlsplit(url).path.strip("/")
    path = re.sub(r"\.git$", "", path)
    return path or urlsplit(url).hostname or url


def normalise(url: str) -> str:
    """Same repository, however it is written (case, .git, trailing slash, www)."""
    u = urlsplit((url or "").strip())
    host = (u.hostname or "").lower().removeprefix("www.")
    path = re.sub(r"\.git$", "", u.path.rstrip("/")).lower()
    return f"{host}{path}"
