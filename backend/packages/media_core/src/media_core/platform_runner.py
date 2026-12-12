"""Isolated metadata extractor. No yt-dlp downloader or external network helper."""

from __future__ import annotations

import io
import json
import sys
import time

from yt_dlp import YoutubeDL
from yt_dlp.globals import plugin_dirs
from yt_dlp.networking.common import RequestDirector, RequestHandler, Response
from yt_dlp.networking.exceptions import HTTPError, TransportError

from .errors import ErrorCode, MediaError
from .platform_http import open_https, provider_host, read_chunks
from .platforms import classify_url, normalize_metadata

plugin_dirs.value = []


class QuietLogger:
    def debug(self, *_args): pass
    def info(self, *_args): pass
    def warning(self, *_args): pass
    def error(self, *_args): pass


class BoundedRH(RequestHandler):
    _SUPPORTED_URL_SCHEMES = ("https",)

    def __init__(self, *, deadline, **kwargs):
        super().__init__(**kwargs)
        self.deadline = deadline
        self.remaining = 32 * 1024 * 1024
        self.failure = None

    def _check_extensions(self, extensions):
        super()._check_extensions(extensions)
        for name in ("cookiejar", "timeout", "keep_header_casing"):
            extensions.pop(name, None)

    def _send(self, request):
        try:
            with open_https(request.url, deadline=self.deadline, method=request.method,
                            headers=self._get_headers(request), data=request.data) as (raw, url):
                body = b"" if request.method == "HEAD" else b"".join(read_chunks(
                    raw, deadline=self.deadline, max_bytes=min(self.remaining, 8 * 1024 * 1024)))
                self.remaining -= len(body)
                response = Response(io.BytesIO(body), url, dict(raw.headers), raw.status, raw.reason)
                if raw.status >= 400:
                    raise HTTPError(response)
                return response
        except MediaError as error:
            self.failure = error
            raise TransportError("Platform request was blocked or exceeded its budget") from None


class BoundedYoutubeDL(YoutubeDL):
    def __init__(self, params, deadline):
        self.deadline = deadline
        self.transport = None
        super().__init__(params)

    def build_request_director(self, _handlers, _preferences=None):
        # Replace all default handlers; no curl, requests, urllib or proxy fallback.
        director = RequestDirector(logger=QuietLogger())
        self.transport = BoundedRH(logger=QuietLogger(), deadline=self.deadline,
                                   headers=self.params["http_headers"])
        director.add_handler(self.transport)
        return director


def extract(url, deadline):
    source = classify_url(url)
    with BoundedYoutubeDL({
        "quiet": True, "no_warnings": True, "logger": QuietLogger(),
        "noplaylist": True, "skip_download": True, "cachedir": False,
        "proxy": "", "socket_timeout": 10, "retries": 0, "extractor_retries": 0,
        "geo_bypass": False, "usenetrc": False, "remote_components": [],
        "js_runtimes": {"node": {}}, "color": {"stdout": "never", "stderr": "never"},
    }, deadline) as extractor:
        try:
            info = extractor.extract_info(source.url, download=False, process=False)
        except Exception:
            if extractor.transport and extractor.transport.failure:
                raise extractor.transport.failure
            raise MediaError(ErrorCode.MEDIA_NOT_FOUND,
                             "This post is unavailable, private, or requires sign-in") from None
        if extractor.transport and extractor.transport.failure:
            raise extractor.transport.failure
    if not isinstance(info, dict):
        raise MediaError(ErrorCode.INVALID_MEDIA, "No video was found in this post")
    normalize_metadata(source.platform, info)  # Reject playlists, private items and live streams.
    if info.get("live_status") in {"is_live", "is_upcoming", "post_live"} or info.get("has_drm"):
        raise MediaError(ErrorCode.UNAUTHORIZED_SOURCE, "This video is live, upcoming, or protected")
    formats = []
    raw_formats = info.get("formats") or ([info] if info.get("url") else [])
    for item in raw_formats:
        if not isinstance(item, dict) or item.get("has_drm") or item.get("fragments"):
            continue
        if item.get("protocol") not in {None, "https"} or item.get("manifest_url"):
            continue
        media_url = item.get("url")
        if not isinstance(media_url, str) or not media_url.startswith("https://"):
            continue
        try:
            provider_host(media_url)
        except MediaError:
            continue
        if len(media_url) > 16384:
            continue
        fields = {key: item.get(key) for key in (
            "format_id", "ext", "vcodec", "acodec", "width", "height",
            "filesize", "filesize_approx", "tbr", "abr", "fps",
        )}
        fields["format_id"] = str(fields["format_id"] or "direct")
        # Dimensions establish a video stream even when its codec is unreported.
        if fields["vcodec"] is None and fields["width"] and fields["height"]:
            fields["vcodec"] = "unknown"
        fields["url"] = media_url
        fields["http_headers"] = {
            k: v for k, v in (item.get("http_headers") or info.get("http_headers") or {}).items()
            if k.lower() in {"user-agent", "referer", "origin", "accept"}
            and isinstance(v, str) and len(v) <= 2048 and "\r" not in v and "\n" not in v
        }
        formats.append(fields)
    # Bound the selectable set while retaining both high resolutions and audio.
    formats = sorted(formats, key=lambda f: (int(f.get("height") or 0), float(f.get("tbr") or 0)), reverse=True)
    video = [f for f in formats if f.get("vcodec") not in (None, "none")][:48]
    audio = [f for f in formats if f.get("vcodec") in (None, "none")][:16]
    result = {"title": info.get("title"), "duration": info.get("duration"),
              "availability": "public", "formats": video + audio}
    normalized = normalize_metadata(source.platform, result)
    valid_ids = {f.format_id for f in normalized.formats}
    result["formats"] = [f for f in result["formats"] if f["format_id"] in valid_ids]
    if not result["formats"]:
        raise MediaError(ErrorCode.INVALID_MEDIA,
                         "No downloadable file is available. This post may require sign-in or use an unsupported stream")
    result["title"] = normalized.title
    result["duration"] = normalized.duration_seconds
    return result


def main():
    try:
        url, seconds, limit = sys.argv[1], float(sys.argv[2]), int(sys.argv[3])
        result = {"info": extract(url, time.monotonic() + seconds)}
        encoded = json.dumps(result, allow_nan=False).encode()
        if len(encoded) > limit:
            raise MediaError(ErrorCode.SIZE_LIMIT_EXCEEDED, "Platform metadata exceeds the size limit")
    except MediaError as error:
        encoded = json.dumps({"error": {"code": error.code.value, "message": str(error)}}).encode()
    except Exception:
        encoded = json.dumps({"error": {"code": "invalid_media", "message": "Platform inspection failed"}}).encode()
    sys.stdout.buffer.write(encoded)


if __name__ == "__main__":
    main()
