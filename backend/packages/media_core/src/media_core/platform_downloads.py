"""Real public-post inspection and bounded acquisition into local media files."""

from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path

from .commands import run_command
from .errors import ErrorCode, MediaError
from .formats import SAFE_DEMUXERS
from .platform_http import open_https, read_chunks
from .platforms import ClassifiedURL, SourceKind, classify_url, normalize_metadata
from .names import safe_stem
from .sources import StagedMedia


def _resolution(item):
    width, height = item.get("width"), item.get("height")
    return min(width, height) if width and height else height or 0


def _has_codec(item, key):
    return item.get(key) not in (None, "none", "")


def choose_tracks(info: dict, format_ids: tuple[str, ...], selection: dict) -> list[dict]:
    """Use only formats offered at inspection; never silently lower quality."""
    formats = [item for item in info["formats"] if item["format_id"] in format_ids]
    audio = sorted((item for item in formats if _has_codec(item, "acodec")),
                   key=lambda item: (not _has_codec(item, "vcodec"), float(item.get("abr") or item.get("tbr") or 0)),
                   reverse=True)
    if selection["output_type"] == "audio":
        if not audio:
            raise MediaError(ErrorCode.MISSING_AUDIO, "This post no longer has an available audio track")
        return [audio[0]]
    videos = [item for item in formats if _has_codec(item, "vcodec") and
              _resolution(item) == selection["resolution"]]
    if not videos:
        raise MediaError(ErrorCode.RESOLUTION_UNAVAILABLE,
                         "This quality is no longer available. Inspect the link again")
    video = max(videos, key=lambda item: (_has_codec(item, "acodec"), float(item.get("tbr") or 0)))
    if _has_codec(video, "acodec") or not audio:
        return [video]
    return [video, audio[0]]


class PublicPlatformDownloader:
    def _extract(self, source: ClassifiedURL, *, deadline, max_metadata_bytes=1024 * 1024,
                 cancelled=lambda: False):
        if source.kind != SourceKind.PLATFORM or classify_url(source.url) != source:
            raise MediaError(ErrorCode.INVALID_SOURCE, "Unsupported platform link")
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise MediaError(ErrorCode.PROCESSING_TIMEOUT, "Platform inspection timed out")
        try:
            output, _ = run_command(
                [sys.executable, "-m", "media_core.platform_runner", source.url,
                 str(remaining), str(max_metadata_bytes)],
                timeout=remaining, failure=ErrorCode.INVALID_MEDIA,
                max_stdout_bytes=max_metadata_bytes, should_cancel=cancelled,
            )
        except MediaError as error:
            if error.code in {ErrorCode.PROCESSING_TIMEOUT, ErrorCode.CANCELLED}:
                raise MediaError(error.code, "Platform inspection timed out" if
                                 error.code == ErrorCode.PROCESSING_TIMEOUT else "Processing was cancelled") from None
            raise MediaError(ErrorCode.INVALID_MEDIA, "Platform inspection failed") from None
        try:
            payload = json.loads(output)
            if "error" in payload:
                error = payload["error"]
                raise MediaError(ErrorCode(error["code"]), error["message"])
            info = payload["info"]
            normalize_metadata(source.platform, info)
            return info
        except (ValueError, TypeError, KeyError):
            raise MediaError(ErrorCode.INVALID_MEDIA, "Platform inspection returned invalid metadata") from None

    def inspect(self, source, *, max_metadata_bytes, timeout_seconds):
        info = self._extract(source, deadline=time.monotonic() + timeout_seconds,
                             max_metadata_bytes=max_metadata_bytes)
        return normalize_metadata(source.platform, info)

    def acquire(self, source, format_ids, selection, destination, *, max_bytes,
                deadline, progress, cancelled):
        info = self._extract(source, deadline=deadline, cancelled=cancelled)
        tracks = choose_tracks(info, format_ids, selection)
        destination = Path(destination)
        destination.mkdir(parents=True, exist_ok=True)
        # Reserve space for a local muxed copy if two source tracks are needed.
        transfer_budget = max_bytes // 2 if len(tracks) == 2 else max_bytes
        downloaded = 0
        paths = []
        name = safe_stem(info.get("title") or "video")
        try:
            for index, track in enumerate(tracks):
                if cancelled():
                    raise MediaError(ErrorCode.CANCELLED, "Processing was cancelled")
                path = destination / f"track-{index}.bin"
                with open_https(track["url"], deadline=deadline,
                                headers=track.get("http_headers")) as (response, _):
                    if response.status != 200:
                        raise MediaError(ErrorCode.MEDIA_NOT_FOUND,
                                         "This video is no longer downloadable. Inspect the link again")
                    with path.open("xb") as output:
                        length = response.getheader("Content-Length")
                        length = int(length) if length and length.isdecimal() else None
                        received = 0
                        for chunk in read_chunks(response, deadline=deadline,
                                                 max_bytes=transfer_budget - downloaded,
                                                 cancelled=cancelled):
                            output.write(chunk)
                            received += len(chunk)
                            downloaded += len(chunk)
                            percent = int((index + received / length) * 100 / len(tracks)) if length else None
                            progress(min(99, percent) if percent is not None else None)
                if path.stat().st_size == 0:
                    raise MediaError(ErrorCode.INVALID_MEDIA, "The platform returned an empty file")
                paths.append(path)
            if len(paths) == 1:
                result = destination / f"{name}.bin"
                paths[0].replace(result)
            else:
                result = destination / f"{name}.mkv"
                args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y"]
                for path in paths:
                    args += ["-protocol_whitelist", "file,pipe", "-format_whitelist", SAFE_DEMUXERS, "-i", str(path)]
                args += ["-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-fs",
                         str(max_bytes - downloaded + 1), "-f", "matroska", str(result)]
                run_command(args, timeout=max(0.01, deadline - time.monotonic()),
                            failure=ErrorCode.FFMPEG_FAILED, should_cancel=cancelled)
                if result.stat().st_size + downloaded > max_bytes:
                    raise MediaError(ErrorCode.SIZE_LIMIT_EXCEEDED, "Platform media exceeds the temporary storage limit")
                for path in paths:
                    path.unlink()
            progress(100)
            return StagedMedia(result, result.name)
        except BaseException:
            shutil.rmtree(destination, ignore_errors=True)
            raise
