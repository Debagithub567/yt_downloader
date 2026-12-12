"""Public extractor, transport and real local-media acquisition boundaries."""

import io
import socket
import sys
import time
from contextlib import contextmanager

import pytest
from yt_dlp.networking import Request
from yt_dlp.networking.exceptions import TransportError

from media_core import platform_downloads as downloads, platform_http as transport, platform_runner as runner
from media_core.engine import MediaEngine
from media_core.errors import ErrorCode, MediaError
from media_core.models import ProcessRequest
from media_core.platforms import PlatformInspection, classify_url, normalize_metadata, platform_snapshot
from media_core.probe import inspect_file
from media_core.sources import LocalFileSource


SOURCE = classify_url("https://youtu.be/AbCdEf12345")
VIDEO = {"format_id": "v720", "height": 720, "width": 1280, "vcodec": "h264",
         "acodec": "none", "url": "https://r1.googlevideo.com/video", "ext": "mp4"}
AUDIO = {"format_id": "a", "vcodec": "none", "acodec": "aac",
         "url": "https://r1.googlevideo.com/audio", "ext": "m4a"}
INFO = {"title": "Public sample", "duration": 1, "formats": [VIDEO, AUDIO]}
SELECTION = {"output_type": "video", "output_format": "mp4", "resolution": 720}


class Response(io.BytesIO):
    def __init__(self, data=b"data", status=200, headers=None):
        super().__init__(data)
        self.status, self.reason = status, "OK"
        self.headers = headers or {"Content-Length": str(len(data))}

    def getheader(self, key, default=None):
        return self.headers.get(key, default)


def test_selection_preserves_quality_and_combines_separate_audio():
    assert downloads.choose_tracks(INFO, ("v720", "a"), SELECTION) == [VIDEO, AUDIO]
    muxed = {**VIDEO, "format_id": "muxed", "acodec": "aac"}
    assert downloads.choose_tracks({**INFO, "formats": [VIDEO, AUDIO, muxed]},
                                   ("v720", "a", "muxed"), SELECTION) == [muxed]
    assert downloads.choose_tracks(INFO, ("a",), {"output_type": "audio"}) == [AUDIO]


@pytest.mark.parametrize("ids,selection,code", [
    (("a",), SELECTION, ErrorCode.RESOLUTION_UNAVAILABLE),
    (("v720",), {"output_type": "audio"}, ErrorCode.MISSING_AUDIO),
    (("v720", "a"), {**SELECTION, "resolution": 1080}, ErrorCode.RESOLUTION_UNAVAILABLE),
])
def test_changed_formats_fail_without_uninspected_fallback(ids, selection, code):
    with pytest.raises(MediaError) as error:
        downloads.choose_tracks(INFO, ids, selection)
    assert error.value.code == code


def test_portrait_resolution_matches_engine_and_snapshot():
    portrait = {**VIDEO, "height": 1920, "width": 1080}
    metadata = normalize_metadata(SOURCE.platform, {**INFO, "formats": [portrait, AUDIO]})
    assert metadata.available_resolutions == (1080,)
    platform_snapshot(PlatformInspection(SOURCE, metadata))
    assert downloads.choose_tracks({"formats": [portrait]}, ("v720",),
                                   {**SELECTION, "resolution": 1080}) == [portrait]


@pytest.mark.parametrize("url", [
    "https://127.0.0.1/video", "https://youtube.com.evil.example/video",
    "https://notyoutube.com/video", "https://googlevideo.com.evil.example/video",
    "file:///etc/passwd", "http://localhost/video",
])
def test_unsupported_network_destinations_never_connect(url, monkeypatch):
    monkeypatch.setattr(transport, "_PinnedHTTPSConnection", lambda *_: pytest.fail("connected"))
    with pytest.raises(MediaError):
        with transport.open_https(url, deadline=time.monotonic() + 5):
            pass


@pytest.mark.parametrize("address", ["127.0.0.1", "10.0.0.1", "169.254.169.254", "::1", "::ffff:127.0.0.1"])
def test_provider_dns_to_nonpublic_network_is_blocked(address, monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *_args, **_kw:
                        [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, 443))])
    monkeypatch.setattr(transport, "_PinnedHTTPSConnection", lambda *_: pytest.fail("connected"))
    with pytest.raises(MediaError) as error:
        with transport.open_https("https://www.youtube.com/watch", deadline=time.monotonic() + 5):
            pass
    assert error.value.code == ErrorCode.UNAUTHORIZED_SOURCE


def test_redirect_revalidates_dns_and_pins_connection(monkeypatch):
    calls, connected = [], []
    public = (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443))

    def dns(host, *_args, **_kwargs):
        calls.append(host)
        return [public] if len(calls) == 1 else [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))]

    class Connection:
        def __init__(self, host, address, timeout): connected.append((host, address))
        def request(self, *_args, **_kwargs): pass
        def getresponse(self): return Response(b"", 302, {"Location": "https://r1.googlevideo.com/video"})
        def close(self): pass

    monkeypatch.setattr(socket, "getaddrinfo", dns)
    monkeypatch.setattr(transport, "_PinnedHTTPSConnection", Connection)
    with pytest.raises(MediaError):
        with transport.open_https("https://www.youtube.com/watch", deadline=time.monotonic() + 5):
            pass
    assert calls == ["www.youtube.com", "r1.googlevideo.com"]
    assert connected == [("www.youtube.com", public)]


def test_socket_timeout_remains_retryable(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *_args, **_kwargs:
                        [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443))])
    class Connection:
        def __init__(self, *_args): pass
        def request(self, *_args, **_kwargs): raise TimeoutError()
        def close(self): pass
    monkeypatch.setattr(transport, "_PinnedHTTPSConnection", Connection)
    with pytest.raises(MediaError) as error:
        with transport.open_https("https://www.youtube.com/", deadline=time.monotonic() + 5):
            pass
    assert error.value.code == ErrorCode.PROCESSING_TIMEOUT


def test_extractor_has_only_bounded_transport_even_when_proxy_configured():
    with runner.BoundedYoutubeDL({"quiet": True, "proxy": "http://127.0.0.1:1"}, time.monotonic() + 5) as extractor:
        director = extractor._request_director
        assert list(director.handlers) == ["Bounded"]


def test_extractor_response_and_total_bytes_are_bounded(monkeypatch):
    @contextmanager
    def opened(*_args, **_kwargs):
        yield Response(b"12345"), "https://www.youtube.com/"

    monkeypatch.setattr(runner, "open_https", opened)
    handler = runner.BoundedRH(logger=runner.QuietLogger(), deadline=time.monotonic() + 5)
    handler.remaining = 4
    with pytest.raises(TransportError):
        handler.send(Request("https://www.youtube.com/"))
    assert handler.failure.code == ErrorCode.SIZE_LIMIT_EXCEEDED


@pytest.mark.parametrize("kwargs,code", [
    ({"max_bytes": 3}, ErrorCode.SIZE_LIMIT_EXCEEDED),
    ({"deadline": 0}, ErrorCode.PROCESSING_TIMEOUT),
    ({"cancelled": lambda: True}, ErrorCode.CANCELLED),
])
def test_transfer_limits(kwargs, code):
    options = {"max_bytes": 100, "deadline": time.monotonic() + 5, **kwargs}
    with pytest.raises(MediaError) as error:
        list(transport.read_chunks(Response(), **options))
    assert error.value.code == code


def test_truncated_transfer_is_rejected():
    with pytest.raises(MediaError) as error:
        list(transport.read_chunks(Response(b"123", headers={"Content-Length": "5"}),
                                   deadline=time.monotonic() + 5, max_bytes=100))
    assert error.value.code == ErrorCode.INVALID_MEDIA


@pytest.mark.parametrize("provider,url", [
    ("youtube", "https://youtu.be/AbCdEf12345"),
    ("instagram", "https://www.instagram.com/reel/Cx12345ab/"),
    ("facebook", "https://www.facebook.com/watch?v=123456789"),
    ("x", "https://x.com/user/status/123456789"),
])
def test_real_extractor_projects_public_single_post_metadata(provider, url, monkeypatch):
    monkeypatch.setattr(runner.BoundedYoutubeDL, "extract_info", lambda *_a, **_kw: INFO)
    result = runner.extract(url, time.monotonic() + 5)
    assert len(result["formats"]) == 2
    metadata = normalize_metadata(classify_url(url).platform, result)
    assert metadata.platform.value == provider
    assert "googlevideo" not in repr(metadata)


def test_video_dimensions_preserve_formats_with_unknown_codec(monkeypatch):
    info = {**INFO, "formats": [{**VIDEO, "vcodec": None, "acodec": None}]}
    monkeypatch.setattr(runner.BoundedYoutubeDL, "extract_info", lambda *_a, **_kw: info)
    projected = runner.extract(SOURCE.url, time.monotonic() + 5)
    metadata = normalize_metadata(SOURCE.platform, projected)
    assert metadata.available_resolutions == (720,)
    assert metadata.formats[0].video_codec == "unknown"
    assert metadata.has_audio is False


@pytest.mark.parametrize("info", [
    {"_type": "playlist", "entries": []}, {**INFO, "is_live": True},
    {**INFO, "availability": "needs_auth"}, {**INFO, "has_drm": True},
    {**INFO, "live_status": "is_upcoming"},
    {**INFO, "formats": [{**VIDEO, "protocol": "m3u8_native"}]},
    {**INFO, "formats": [{**VIDEO, "fragments": [{"url": "https://example.com"}]}]},
])
def test_rejects_private_live_playlist_drm_and_manifest_only_posts(info, monkeypatch):
    monkeypatch.setattr(runner.BoundedYoutubeDL, "extract_info", lambda *_a, **_kw: info)
    with pytest.raises(MediaError):
        runner.extract(SOURCE.url, time.monotonic() + 5)


def test_real_acquirer_downloads_merges_and_converts_separate_tracks(sample_media, tmp_path, monkeypatch):
    video = sample_media["silent"].read_bytes()
    audio = sample_media["audio"].read_bytes()
    info = {**INFO, "formats": [{**VIDEO, "height": 360, "width": 640}, AUDIO]}
    downloader = downloads.PublicPlatformDownloader()
    monkeypatch.setattr(downloader, "_extract", lambda *_args, **_kwargs: info)

    @contextmanager
    def opened(url, **_kwargs):
        yield Response(video if url.endswith("video") else audio), url

    monkeypatch.setattr(downloads, "open_https", opened)
    progress = []
    staged = downloader.acquire(SOURCE, ("v720", "a"), {**SELECTION, "resolution": 360},
                                tmp_path / "input", max_bytes=10 * 1024 * 1024,
                                deadline=time.monotonic() + 30, progress=progress.append, cancelled=lambda: False)
    inspected = inspect_file(staged.path)
    assert inspected.video_streams and inspected.audio_streams
    assert progress[-1] == 100
    assert list(staged.path.parent.iterdir()) == [staged.path]
    result = MediaEngine().process(LocalFileSource(staged.path.parent), ProcessRequest(
        source_reference=staged.filename, output_dir=tmp_path / "output", **{**SELECTION, "resolution": 360}))
    assert result.media.video_streams[0].height == 360
    assert result.media.audio_streams


@pytest.mark.parametrize("mode,code", [("size", ErrorCode.SIZE_LIMIT_EXCEEDED),
                                      ("cancel", ErrorCode.CANCELLED),
                                      ("missing", ErrorCode.MEDIA_NOT_FOUND)])
def test_acquisition_failure_cleans_input_directory(mode, code, tmp_path, monkeypatch):
    downloader = downloads.PublicPlatformDownloader()
    monkeypatch.setattr(downloader, "_extract", lambda *_args, **_kwargs: INFO)

    @contextmanager
    def opened(url, **_kwargs):
        yield Response(b"x" * 10, status=404 if mode == "missing" else 200), url

    monkeypatch.setattr(downloads, "open_https", opened)
    destination = tmp_path / "input"
    with pytest.raises(MediaError) as error:
        downloader.acquire(SOURCE, ("v720", "a"), SELECTION, destination,
                           max_bytes=8 if mode == "size" else 100,
                           deadline=time.monotonic() + 5, progress=lambda _: None,
                           cancelled=lambda: mode == "cancel")
    assert error.value.code == code
    assert not destination.exists()


def test_metadata_subprocess_deadline_terminates_active_extractor(monkeypatch):
    real_run = downloads.run_command
    def sleeping(_args, **kwargs):
        return real_run([sys.executable, "-c", "import time; time.sleep(30)"], **kwargs)
    monkeypatch.setattr(downloads, "run_command", sleeping)
    before = time.monotonic()
    with pytest.raises(MediaError) as error:
        downloads.PublicPlatformDownloader().inspect(SOURCE, max_metadata_bytes=1024, timeout_seconds=0.1)
    assert error.value.code == ErrorCode.PROCESSING_TIMEOUT
    assert time.monotonic() - before < 3


def test_metadata_subprocess_cancellation_terminates_active_extractor(monkeypatch):
    real_run = downloads.run_command
    def sleeping(_args, **kwargs):
        return real_run([sys.executable, "-c", "import time; time.sleep(30)"], **kwargs)
    monkeypatch.setattr(downloads, "run_command", sleeping)
    with pytest.raises(MediaError) as error:
        downloads.PublicPlatformDownloader()._extract(SOURCE, deadline=time.monotonic() + 10, cancelled=lambda: True)
    assert error.value.code == ErrorCode.CANCELLED


def test_extractor_error_does_not_return_raw_provider_details(monkeypatch):
    def failed(*_args, **_kwargs):
        raise Exception("https://signed.example/?token=secret /private/file")
    monkeypatch.setattr(runner.BoundedYoutubeDL, "extract_info", failed)
    with pytest.raises(MediaError) as error:
        runner.extract(SOURCE.url, time.monotonic() + 5)
    assert "secret" not in str(error.value)
    assert "private/file" not in str(error.value)
