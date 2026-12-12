# Media Downloader

A video downloader and converter for public YouTube, Instagram, Facebook, and X/Twitter posts, local uploads, and approved direct HTTPS media links. Paste a link, inspect available qualities, choose MP4 or audio, and prepare a download. Only download media you own or are authorized to use. The API queues jobs and serves results using a private job capability.

Platform extraction uses pinned yt-dlp, its bundled JavaScript challenge support, and Node.js 22. Docker supplies these dependencies. Public single-video posts with direct HTTPS media formats are supported; sign-in, private posts, playlists, live streams, DRM, and manifest-only HLS/DASH media are unsupported. Provider restrictions can make an otherwise public post unavailable. Direct-file URLs require `MEDIA_ALLOWED_HOSTS`; social post URLs use a separate provider/CDN policy.

## Project layout

```text
yt_downloader/
├── frontend/                  Next.js host for the approved frontend
│   ├── design/                Original portable export and CODEX_HANDOFF.md
│   ├── src/app/               Page shell and browser initialization
│   ├── src/lib/approved-ui.js Approved three-step interface
│   ├── src/lib/integration.ts Inspection → selection → job → download adapter
│   └── src/lib/api/           Typed API client and capability handling
├── backend/
│   ├── services/api/          FastAPI routes
│   ├── services/worker/       Redis/RQ processing worker
│   ├── packages/media_core/   Shared extraction and conversion engine
│   └── infra/                 Backend Dockerfile
├── docs/
└── compose.yaml               Runs the entire application
```

The supplied frontend is now the home page. Its original export and handoff are
preserved in `frontend/design/`; run the integrated app below instead of serving
that preview directly. The previous React page is retained in `frontend/src/legacy/`
for reference and is not routed. Existing backend work and downloaded files are preserved.

Links use the same-origin `/api` proxy automatically: no browser API setting or CORS
setup is needed. The interface displays only backend-supported output choices,
creates a conversion job, shows preparation progress, then fetches the actual file
with its private job capability. Credentials stay in memory. A retry after a status
or download interruption reuses the existing job. Browser downloads are limited to
256 MiB; choose a smaller format for larger outputs.

As requested by the handoff, local files stay on the device and are saved unchanged;
the browser does not upload or convert them. TikTok and Vimeo are not supported by
the current backend. Approved direct HTTPS links require `MEDIA_ALLOWED_HOSTS` in
both API and worker environments; arbitrary direct URLs are rejected.

## Run with Docker Compose

Requirements: Docker with Compose. From the repository root:

```sh
docker compose up --build
```

Open <http://localhost:3000>. The API health endpoint is <http://localhost:8000/api/health>; it returns `{"status":"ok"}`. Stop with `docker compose down`. To remove local Redis and media volumes too, run `docker compose down -v`.

The Compose stack runs four services: `web`, `api`, `worker`, and `redis`. The API and worker share a Docker volume at `/data`. Redis is private to the Compose network. The web and API ports bind to localhost.

## Run services on the host

Node.js 22, Python 3.12 or newer, Redis, FFmpeg, and ffprobe are needed for host-based development. Copy `.env.example` to `.env` and export the values in your shell; the services do not automatically read that file.

```sh
npm ci
npm run dev:web
```

In another shell, create a virtual environment and install the Python packages:

```sh
python3.12 -m venv .venv
source .venv/bin/activate
pip install -e ./backend/packages/media_core -e './backend/services/api[test]' -e ./backend/services/worker
uvicorn media_api.main:app --reload
```

On this Mac, the working project-local Python 3.13.18 interpreter is `.python-runtime/python/bin/python3.13`; use it in place of `python3.12` when recreating `.venv`. The project-local runtime is ignored by Git.

To start the worker after Redis is running:

```sh
source .venv/bin/activate
python -m media_worker.main
```

Set `API_INTERNAL_URL=http://localhost:8000` when running the web app outside Compose.

## Checks

```sh
npm run lint:web
npm run build:web
npm test --workspace @media-downloader/web
source .venv/bin/activate
pytest backend/packages/media_core/tests backend/services/api/tests backend/services/worker/tests
docker compose config
```

The integrated frontend was verified with 78 frontend tests, 252 backend tests,
lint, a production build, Compose startup, desktop/mobile browser checks, and a
real browser download of a Creative Commons Big Buck Bunny video: 360p MP4,
30,413,086 bytes, with video and audio confirmed by ffprobe. Browser tests also
checked generated media through the real worker and unchanged local-file bytes.
See [frontend verification instructions](frontend/README.md) to repeat the checks.

The container dependency install also reported existing npm audit findings
(8 moderate, 1 critical). Dependency upgrades remain separate from this frontend
integration; review these before public deployment.

With the stack running, verify an actual public YouTube download through the frontend proxy:

```sh
.venv/bin/python backend/services/api/tests/live_platform_integration.py
```

This opt-in check downloads a 360p Creative Commons Big Buck Bunny video, verifies the resulting MP4 and authorization checks, and deletes its local verification copy. The server result follows the normal retention policy. See [the platform implementation guide](docs/PHASE_5A_2_IMPLEMENTATION.md) for scope and limits.

## Media engine

The engine is called from Python independently of the API and RQ worker. It accepts staged local uploads beneath an explicitly chosen root, or direct HTTPS URLs from exact allowlisted hostnames. It inspects streams with ffprobe, offers feasible MP4 resolutions, and produces MP4, M4A, MP3, or compatible original-audio files. See [the media engine guide](docs/media_engine.md) for exact local test commands, configuration, and limits.

## Configuration

| Variable | Used by | Default | Purpose |
| --- | --- | --- | --- |
| `API_INTERNAL_URL` | web server | `http://localhost:8000` | Server-side target for the `/api/*` rewrite. Compose uses `http://api:8000`. |
| `REDIS_URL` | API and worker | `redis://localhost:6379/0` | Queue connection. Compose uses its private Redis service. |
| `MEDIA_STORAGE_DIR` | API and worker | `./data` | Shared temporary media directory. Compose uses `/data`. |
| `JOB_RETENTION_SECONDS` | API and worker | `86400` | Time to retain a terminal job and its output. |

`API_INTERNAL_URL` is a trusted deployment setting. Do not set it from a user-supplied URL.

## Operational limits

This is a development scaffold, not a public download service. The Phase 3 API, worker, delivery, and cleanup paths have been verified with real Docker Compose, Redis, RQ, and FFmpeg using local fixtures. Expired storage is recovered by scheduled cleanup, worker maintenance, or a later API inspection/job submission. If worker activity and API inspection/job submission all stop, expired files remain until one resumes. Directories with neither an expiry marker nor a deletion marker are preserved for manual review. Cancellation during a bounded source copy takes effect after that copy finishes. Public deployment still needs rate limiting, observability, and production configuration. The Compose file uses development commands and bind mounts.

See [the Phase 3 implementation and verification report](docs/PHASE_3_IMPLEMENTATION.md) for endpoints, lifecycle, settings, and test results.

See [the Phase 4 typed API client guide](docs/PHASE_4_MILESTONE_A.md) for the browser contract, credential handling, and frontend verification commands.
See [the Phase 4 submission and progress guide](docs/PHASE_4_MILESTONE_B.md) for the browser workflow and polling behavior.
See [the Phase 4 secure download guide](docs/PHASE_4_MILESTONE_C.md) for result delivery and browser memory limits.
See [the Phase 4 interface guide](docs/PHASE_4_MILESTONE_D.md) for responsive layout and accessibility behavior.

See [the architecture document](docs/architecture.md) for data flow, boundaries, and planned phases.
