"""Bounded HTTPS transport shared by extractors and media acquisition."""

from __future__ import annotations

import http.client
import time
from contextlib import contextmanager
from urllib.parse import urljoin, urlsplit

from .errors import ErrorCode, MediaError
from .sources import DirectURLSource, _PinnedHTTPSConnection


PROVIDER_DOMAINS = (
    "youtube.com", "youtube-nocookie.com", "youtu.be", "googlevideo.com",
    "ytimg.com", "googleapis.com", "google.com", "ggpht.com",
    "instagram.com", "cdninstagram.com", "facebook.com", "fb.watch",
    "fbcdn.net", "fbsbx.com", "twitter.com", "x.com", "twimg.com",
)


def provider_host(url: str) -> str:
    try:
        host = urlsplit(url).hostname or ""
    except ValueError:
        host = ""
    host = host.lower()
    if not any(host == domain or host.endswith("." + domain) for domain in PROVIDER_DOMAINS):
        raise MediaError(ErrorCode.UNAUTHORIZED_SOURCE, "Media requested an unsupported host")
    return host


@contextmanager
def open_https(url: str, *, deadline: float, method="GET", headers=None, data=None):
    """Validate and pin every connection, including redirects; never use proxies."""
    current = url
    headers = {key: value for key, value in (headers or {}).items()
               if key.lower() not in {"host", "authorization", "proxy-authorization",
                                      "accept-encoding", "connection", "content-length"}}
    headers.update({"Accept-Encoding": "identity", "Connection": "close"})
    if method not in {"GET", "HEAD", "POST"} or data is not None and (
            not isinstance(data, bytes) or len(data) > 1024 * 1024):
        raise MediaError(ErrorCode.INVALID_SOURCE, "Unsupported platform request")
    for redirect in range(6):
        host = provider_host(current)
        validator = DirectURLSource({host}, connect_timeout_seconds=10)
        host, target, address = validator._validated(current, deadline)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise MediaError(ErrorCode.PROCESSING_TIMEOUT, "Platform request timed out")
        connection = _PinnedHTTPSConnection(host, address, min(10, remaining))
        try:
            connection.request(method, target, body=data, headers=headers)
            response = connection.getresponse()
            if response.status in {301, 302, 303, 307, 308}:
                location = response.getheader("Location")
                if not location or redirect == 5:
                    raise MediaError(ErrorCode.INVALID_SOURCE, "Platform redirect limit exceeded")
                following = urljoin(current, location)
                if urlsplit(current).hostname != urlsplit(following).hostname:
                    headers = {k: v for k, v in headers.items() if k.lower() not in {"cookie", "origin", "referer"}}
                if response.status == 303 or response.status in {301, 302} and method == "POST":
                    method, data = "GET", None
                current = following
                continue
            encoding = response.getheader("Content-Encoding", "identity").lower()
            if encoding not in {"identity", ""}:
                raise MediaError(ErrorCode.INVALID_SOURCE, "Compressed platform responses are unsupported")
            yield response, current
            return
        except TimeoutError as error:
            raise MediaError(ErrorCode.PROCESSING_TIMEOUT, "Platform request timed out") from error
        except (OSError, http.client.HTTPException) as error:
            raise MediaError(ErrorCode.INVALID_SOURCE, "Could not retrieve public platform media") from error
        finally:
            connection.close()


def read_chunks(response, *, deadline, max_bytes, cancelled=lambda: False):
    length = response.getheader("Content-Length")
    if length and length.isdecimal() and int(length) > max_bytes:
        raise MediaError(ErrorCode.SIZE_LIMIT_EXCEEDED, "Platform media exceeds the size limit")
    size = 0
    while True:
        if cancelled():
            raise MediaError(ErrorCode.CANCELLED, "Processing was cancelled")
        if time.monotonic() >= deadline:
            raise MediaError(ErrorCode.PROCESSING_TIMEOUT, "Platform request timed out")
        chunk = response.read1(min(64 * 1024, max_bytes - size + 1))
        if not chunk:
            break
        size += len(chunk)
        if size > max_bytes:
            raise MediaError(ErrorCode.SIZE_LIMIT_EXCEEDED, "Platform media exceeds the size limit")
        yield chunk
    if length and length.isdecimal() and int(length) != size:
        raise MediaError(ErrorCode.INVALID_MEDIA, "Platform transfer was incomplete")
