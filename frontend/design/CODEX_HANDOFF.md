# Codex backend integration handoff

## Scope requested by the owner
Connect this finalized frontend to the existing backend. Preserve the current design, responsive layout, copy style, and three-step flow. Do not add product features. Do not deploy; the owner will handle deployment later.

## What is included
- `dist/index.html`: the exact approved frontend, unchanged from source commit `9b9dd63fb1b5f22bae2dbfc88b8deb0cb0b63713`.
- `README.md`: current frontend API contract and previous browser verification notes.
- No package installation or build step is required. CSS, SVG icons and application JavaScript are embedded in the HTML.
- Google Fonts is the only external visual resource (DM Sans and Instrument Serif); system/Georgia fallbacks are defined.
- Hosting configuration, Git internals and credentials are intentionally excluded from this portable export.

## Run locally
From this extracted project folder:

```sh
python3 -m http.server 8080 --directory dist
```

Open http://localhost:8080. With no API configured, link resolution is explicitly a sample preview; it does not download real remote media.

## Integration approach
1. Inspect the existing backend routes, request/response schemas and authentication before changing this frontend.
2. Adapt the frontend adapter to that backend, or add a small response mapping layer. The documented `/resolve` and `/download` routes describe this frontend's current expectations; they are not a requirement to rewrite the backend.
3. Set the API base before the main application script, for example:

```html
<script>window.MEDIA_DOWNLOADER_API = 'http://localhost:8000';</script>
```

For an API at the same origin root, use `'/'` rather than an empty string (the current mode check is truthiness-based). A prefix such as `'/api'` also works. Never place server secrets in this public frontend.

4. Relevant functions in the main script:
   - `request(path, body)`: JSON POST requests; currently a 30-second timeout and no custom authentication.
   - `resolveMedia()`: metadata and available output formats; sample fallback only when no API base is set.
   - `download()`: direct URL or a preparation call, followed by a browser download/open action.
   - `safeUrl()`: accepted download URL schemes.
   - `render()` and `setStep()`: UI and progress; preserve their appearance.
5. Map only the formats the backend actually returns. Keep stable format IDs through selection and preparation.
6. If the backend uses asynchronous jobs, adapt the adapter and existing loading/error states to its job polling contract. Do not imply that a download URL is ready before it exists.
7. Configure CORS if origins differ. Adapt auth to the actual backend; the current requests do not opt into cross-origin cookies.
8. Ensure download URLs are usable by a normal browser navigation. A separate authenticated fetch might be needed if a file endpoint requires custom authorization headers. Cross-origin attachments should have an appropriate Content-Disposition header on the file response.
9. Local uploads currently remain in the browser and can be saved unchanged. There is no conversion/upload endpoint wired up. Preserve that behavior unless the existing backend already provides the required integration and the owner wants it connected.
10. Once real integration works, update preview-specific notices/dialog text to accurately describe the live behavior. Keep the approved visual design. Remove sample behavior from a production configuration or make configuration failures explicit.

## Acceptance checks with the real backend
- Valid permitted link resolves to the correct title/platform and real available formats.
- Video/audio tabs reflect available formats, including audio-only or video-only responses.
- Selected format ID reaches the correct backend operation and output.
- Empty/invalid URLs, unsupported sources, backend failures, no formats, timeouts and expired URLs produce useful visible errors.
- Returned files contain the expected playable video/audio. Opening a URL alone does not prove a file downloaded successfully.
- Restart/back navigation and local upload behavior remain usable.
- Desktop and narrow mobile layouts remain visually unchanged.

## Suggested prompt to start
Read CODEX_HANDOFF.md and inspect my existing backend. Connect this finalized frontend to it, adapting the frontend API adapter to the actual backend contracts. Preserve the approved design and current scope. Verify real metadata, format selection, download responses, and error states. Do not add features or deploy anything.
