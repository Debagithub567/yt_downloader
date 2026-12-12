# Public video link acquisition

The application now connects `PublicPlatformDownloader` to the production API
and worker. YouTube, Instagram, X/Twitter and Facebook share the existing
inspection → source capability → queue → worker → protected-download flow.
Local uploads and allowlisted direct HTTPS media files retain their existing
behavior. `create_app()` still permits an absent or injected inspector for tests;
`media_api.main` explicitly supplies the real implementation.

## Extraction and formats

`platform_runner` runs pinned `yt-dlp[default]==2026.12.06` in a separate process.
Node.js 22 and the pinned dependency's bundled EJS package provide JavaScript
challenge support. Docker includes Node in the Python image. The host setup
requires Node on PATH. Plugins, remote component downloads, user credentials,
proxy use, automatic geo bypass and retries are disabled.

The extractor retrieves metadata only. Its only request handler uses the
application's pinned HTTPS transport; default yt-dlp handlers are replaced,
including for secondary metadata and manifest requests. Raw responses are
limited to 8 MiB each and 32 MiB across an extraction; projected extractor output
is capped by `platform_metadata_max_bytes` (1 MiB by default). The parent process
enforces the inspection deadline (60 seconds by default) and kills the process
group on timeout or cancellation during worker acquisition.

Only direct HTTPS file formats are offered. Manifest-only HLS/DASH streams,
fragmented formats, playlists, multi-video carousels, private/login-required,
live/upcoming and DRM content are rejected. Unknown codecs and dimensions remain
unknown; formats without enough metadata to establish a usable stream cannot be
offered. A public post can therefore be unavailable through this application.
Facebook watch, reel, video.php, user/videos, share/v, share/r and fb.watch link
shapes are recognized. YouTube watch, shorts and youtu.be, Instagram p/reel/tv,
and X/Twitter status links retain their supported shapes.

Platform quality choices are the intersection of reported native resolutions
and engine-supported sizes (360, 480, 720, 1080, 1440, 2160). Portrait quality uses
the shorter dimension, matching the conversion engine. Native 144p/240p or
nonstandard-only resolutions are not currently offered. Uploads/direct media
retain their existing downscale choices. Audio choices are offered only when
the provider reports an audio stream.

## Acquisition and delivery

The worker refreshes metadata and selects only saved format IDs. Missing formats
or a changed resolution fail safely and require reinspection. A matching muxed
video is preferred; otherwise video and audio are downloaded separately and
merged by FFmpeg using local inputs only (`file,pipe` and the safe demuxer list).
The existing media engine probes, remuxes/transcodes and verifies the result.
Source titles produce sanitized filenames.

Each outbound URL and redirect must target a recognized provider/CDN domain,
use credential-free HTTPS on port 443, and resolve exclusively to public IP
addresses. Connections pin a checked address while retaining TLS hostname
verification. Proxy environment variables are not used. Cross-host redirects
drop cookie, origin and referer headers. Signed media URLs and raw extractor
errors never enter API responses or Redis snapshots.

Transfers enforce cumulative byte limits, deadlines, cancellation and complete
response lengths. Failed transfers remove their input directory. Two-track
downloads reserve half their effective byte budget for the merged file; this
keeps acquisition files plus their merged copy within the temporary disk budget.
The worker's existing retry, cancellation and expiry cleanup remains in force.
Only known extractor audio codecs are offered; downloading a video still retains
audio found by the subsequent real media probe.

Results use the existing bearer-protected download endpoint. Browser delivery
still buffers a Blob and capabilities still live only in page memory. Public
deployment still needs the rate limits, resource quotas and operational work
listed in the README.

## Verification

Automated coverage includes provider URL classification and projected metadata,
actual stream selection, portrait sizes, redirects and DNS changes, blocked
addresses, transport replacement, raw byte limits, incomplete transfers,
deadline/cancellation process termination, private/live/playlist/DRM rejection,
partial-file cleanup, real local FFmpeg track merging/conversion, and acquisition
through the worker and protected delivery. Provider network responses are mocked
in the normal test suite.

Controlled live checks succeeded for YouTube metadata, 360p acquisition and a
verified MP4 with audio using the public Creative Commons Big Buck Bunny video.
Instagram metadata extraction succeeded for a public Instagram reel. The sampled
X post was unavailable; the sampled Facebook post had insufficient format
metadata. Those two providers have not been verified with a successful live
download. The old yt-dlp `BaW_jenozKc` fixture is currently unavailable and is not
used for verification.

The full Docker Compose flow also passed through the Next.js proxy, live Redis/RQ,
worker and bearer-protected download endpoint. The 360p output was verified with
ffprobe and contained both video and audio. That check exposed an existing output
filename bug for longer titles; the engine now reserves space for its UUID suffix
within the delivery layer's 80-character stem limit, with worker regression tests.
Browser interaction/accessibility checks passed, along with platform format
selection and overflow checks at 320, 375, 768, 1024 and 1440 pixel widths.

For an opt-in full running-stack check through the Next.js proxy:

```sh
docker compose up --build -d
.venv/bin/python backend/services/api/tests/live_platform_integration.py
```

The script uses the Big Buck Bunny video, checks the queued worker result,
download authorization, file size and actual MP4 streams, and removes its local
verification copy. Server-side fixtures follow normal retention. Other
authorized public video links can be supplied using `--url` and `--resolution`.
