# Integrated frontend

Run from the repository root with `docker compose up --build`, then open
http://localhost:3000. For host development use `npm run dev:web` while the API,
worker, and Redis are running (see the root README).

`design/` is the unchanged portable export supplied by the owner, including
[CODEX_HANDOFF.md](design/CODEX_HANDOFF.md). The Next.js page reads its markup and
styles, excludes its sample script, and initializes `src/lib/approved-ui.js`.
This keeps the approved layout and three-step flow. Small text corrections remove
preview notices and unsupported-provider claims. The local-file path still saves
the original file without sending it to the backend.

`src/lib/integration.ts` maps backend inspection responses to display formats and
exact job selections. It uses the existing typed API client for inspection,
submission, polling, cancellation on reset, and authenticated file retrieval.
No `/resolve` or `/download` compatibility endpoint is added. Browser requests go
to `/api/v1/*`; Next.js proxies them to trusted `API_INTERNAL_URL`.

The old React implementation remains in `src/legacy/page.tsx`, with its supporting
workflow library/tests, as a reference. It does not serve a route.

Checks from the root:

```sh
npm run lint:web
npm run build:web
npm test --workspace @media-downloader/web
```

Optional browser verification with the stack running:

```sh
.venv/bin/python -m pip install playwright
.venv/bin/python -m playwright install chromium
.venv/bin/python frontend/tests/browser-integration.py --live-fixture
# Also download permitted real public media through the full stack:
.venv/bin/python frontend/tests/browser-integration.py --live-url 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
```

The fixture check uploads generated media through the real API, then supplies its
inspection to the browser so selection, queue processing, and file delivery run
without an external provider. The `--live-url` check resolves the actual public link.

Historical `browser-qa.mjs` and `browser-platform-qa.mjs` target the previous UI.
Use `browser-integration.py` for the integrated export.
