"""address.py — where a site's URL leads, and a refusal if any hop isn't on the public internet."""

import ipaddress
import os
import socket
import urllib.error
import urllib.parse
import urllib.request

# The same browser name seo.py sends, so a site that redirects by user agent answers both alike.
UA = "Mozilla/5.0 (HobbesSEO)"


class NotPublic(Exception):
    """A URL that leads to a private address. The container never loads it."""


class Locked(Exception):
    """A site behind a password. Measuring it would score the password page."""


def check(url):
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise NotPublic(url)
    if os.environ.get("HOBBES_ALLOW_PRIVATE"):   # set only by smoke.sh, whose site runs on the host
        return
    for *_, addr in socket.getaddrinfo(u.hostname, None, type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(addr[0]).is_global:
            raise NotPublic(url)


class PublicOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def resolve(url):
    """The URL after its redirects, with every hop checked. Raises NotPublic, Locked, or OSError when
    nothing answers. Any other error page is still an answer: the lab decides what it means."""
    check(url)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.build_opener(PublicOnly).open(req, timeout=30) as r:
            final = r.geturl()
    except urllib.error.HTTPError as e:
        if e.code == 401:
            raise Locked(url)
        final = e.geturl()
    if urllib.parse.urlsplit(final).path.endswith("/password"):   # where a private Shopify store sends every page
        raise Locked(url)
    return final
