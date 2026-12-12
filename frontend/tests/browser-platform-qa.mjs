// Opt-in UI check using a fresh page in an isolated Chromium CDP browser.
// The frontend must run at localhost:3000. Provider responses are mocked.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

const endpoint = process.env.BROWSER_CDP_URL ?? "http://127.0.0.1:9223";
const page = await fetch(`${endpoint}/json/new?http://localhost:3000`, { method: "PUT" }).then((r) => r.json());
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let next = 0;
const pending = new Map();
socket.onmessage = ({ data }) => {
  const result = JSON.parse(data);
  if (!result.id) return;
  const request = pending.get(result.id);
  if (!request) return;
  pending.delete(result.id);
  clearTimeout(request.timer);
  if (result.error) request.reject(new Error(JSON.stringify(result.error)));
  else request.resolve(result.result);
};
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 10_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function until(expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Page did not reach state: ${expression}`);
}

try {
  await send("Page.enable");
  await send("Runtime.enable");
  const source = `(() => {
    const original = window.fetch;
    window.fetch = async (resource, options) => {
      if (!String(resource).endsWith('/v1/media/inspect')) return original(resource, options);
      return Response.json({
        source_id: 'b'.repeat(32), source_token: 'qa_source_capability',
        expires_at: new Date(Date.now() + 3600000).toISOString(),
        source_kind: 'platform', platform: 'facebook', media: null,
        platform_inspection: {
          source_url: 'https://www.facebook.com/watch?v=123456789', platform: 'facebook',
          title: 'A public sample video', duration_seconds: 18, available_resolutions: [720,360],
          has_audio: true, estimated_source_size_bytes: null, formats: [],
        },
        video_options: [720,360].map(resolution => ({resolution, video_action:'transcode',audio_action:'transcode',output_format:'mp4'})),
        audio_options: ['m4a','mp3'],
      }, {status:201});
    };
  })();`;
  await send("Page.addScriptToEvaluateOnNewDocument", { source });
  await send("Page.reload", { ignoreCache: true });
  await until('!!document.querySelector("#media-url")');
  await new Promise((resolve) => setTimeout(resolve, 500));
  await evaluate('document.querySelector("#media-url").focus()');
  await send("Input.insertText", { text: "https://www.facebook.com/reel/123456789" });
  await evaluate('document.querySelector(".action-row button").click()');
  await until('!!document.querySelector("#resolution")');
  assert.deepEqual(await evaluate('[...document.querySelector("#resolution").options].map(o=>o.value)'), ["720", "360"]);
  assert.equal(await evaluate('document.querySelectorAll(".format-option").length'), 3);
  assert.match(await evaluate('document.querySelector(".source-summary").textContent'), /Facebook/);
  assert.equal(await evaluate('document.querySelector(".stepper [aria-current=step]").textContent.trim()'), "02Choose format");
  assert.equal(await evaluate('document.querySelector("#media-url")'), null, "Only the current workflow stage should render");
  assert.equal(await evaluate('document.querySelector(".output-action button").textContent.trim()'), "Prepare download");
  await evaluate('document.querySelector("input[value=mp3]").click()');
  await until('!!document.querySelector("#bitrate")');
  assert.equal(await evaluate('document.querySelector("#resolution")'), null);
  await evaluate('document.querySelector("input[value=mp4]").click()');
  await until('!!document.querySelector("#resolution")');
  for (const width of [320, 375, 768, 1024, 1440]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), `Overflow at ${width}px`);
    if (width === 375 || width === 1440) {
      const screenshot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      await writeFile(`/private/tmp/media-downloader-platform-${width}.png`, Buffer.from(screenshot.data, "base64"));
    }
  }
  await evaluate('document.querySelector(".source-summary button").click()');
  await until('!!document.querySelector("#media-url")');
  assert.equal(await evaluate('document.querySelector("#resolution")'), null);
  await evaluate('document.querySelector(".return-button").click()');
  await until('!!document.querySelector("#resolution")');
  console.log("Platform quality selection and responsive checks passed at 320, 375, 768, 1024, and 1440px.");
} finally {
  await send("Page.close").catch(() => {});
  socket.close();
}
