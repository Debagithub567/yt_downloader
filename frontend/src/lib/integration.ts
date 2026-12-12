import { MediaApi } from "./api/media.ts";
import type { DownloadedResult, InspectedSource, JobCapability, JobSelection, JobStatus } from "./api/types.ts";

export interface DisplayFormat {
  id: string;
  type: "video" | "audio";
  label: string;
  detail: string;
  extension: string;
  selection: JobSelection;
}

/** IDs identify backend output selections, not provider-specific stream IDs. */
export function mapInspection(source: InspectedSource) {
  const formats: DisplayFormat[] = source.video_options.map(option => ({
    id: `video-mp4-${option.resolution}`, type: "video", label: `${option.resolution}p`,
    detail: "Video · MP4", extension: "MP4",
    selection: { output_type: "video", output_format: "mp4", resolution: option.resolution },
  }));
  for (const output of source.audio_options) {
    if (output === "mp3") {
      for (const bitrate of [320, 192, 128]) formats.push({
        id: `audio-mp3-${bitrate}`, type: "audio", label: `${bitrate} kbps`,
        detail: "Audio · MP3", extension: "MP3",
        selection: { output_type: "audio", output_format: "mp3", audio_bitrate_kbps: bitrate },
      });
    } else {
      formats.push({
        id: `audio-${output}`, type: "audio", label: output === "original" ? "Original" : "M4A",
        detail: output === "original" ? "Source audio codec" : "AAC audio · M4A",
        extension: output === "original" ? "Audio" : "M4A",
        selection: { output_type: "audio", output_format: output },
      });
    }
  }
  if (!formats.length) throw new Error("No downloadable formats were found for this link.");
  const names = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", x: "Twitter / X" };
  return {
    title: source.media?.title ?? source.platform_inspection?.title ?? "Your media",
    platform: source.platform ? names[source.platform] : "Direct media",
    formats,
  };
}

function pause(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const aborted = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", aborted); resolve(); }, milliseconds);
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
  });
}

/** Source and job capabilities live only in this instance, never URLs or storage. */
export class LinkDownloader {
  private source: InspectedSource | null = null;
  private job: JobCapability | null = null;
  private selectionId: string | null = null;
  private controller = new AbortController();
  private readonly api: MediaApi;
  private readonly pollMs: number;
  constructor(api = new MediaApi(), pollMs = 1000) { this.api = api; this.pollMs = pollMs; }

  reset() {
    this.controller.abort();
    if (this.job) void this.api.cancelJob(this.job, { timeoutMs: 5000 }).catch(() => {});
    this.controller = new AbortController();
    this.source = null;
    this.job = null;
    this.selectionId = null;
  }

  async inspect(url: string) {
    this.reset();
    const signal = this.controller.signal;
    const source = await this.api.inspectUrl(url, { signal });
    signal.throwIfAborted();
    const mapped = mapInspection(source);
    this.source = source;
    return mapped;
  }

  async download(formatId: string, progress: (status: JobStatus | null) => void): Promise<DownloadedResult> {
    const source = this.source;
    if (!source) throw new Error("Add your media link again to refresh its download options.");
    const format = mapInspection(source).formats.find(format => format.id === formatId);
    if (!format) throw new Error("Choose one of the available formats.");
    const signal = this.controller.signal;
    if (this.job && this.selectionId !== formatId) {
      await this.api.cancelJob(this.job, { signal });
      this.job = null;
    }
    if (!this.job) {
      const accepted = await this.api.createJob(source, format.selection, { signal });
      // A reset may happen while the submission response is in flight.
      if (signal.aborted) {
        void this.api.cancelJob(accepted, { timeoutMs: 5000 }).catch(() => {});
        signal.throwIfAborted();
      }
      this.job = accepted;
      this.selectionId = formatId;
    }
    const job = this.job;
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
      const status = await this.api.getJobStatus(job, { signal });
      signal.throwIfAborted();
      progress(status);
      if (status.status === "failed" || status.status === "cancelled") {
        this.job = null;
        throw new Error(status.error?.message ?? "Media preparation was cancelled. Try again.");
      }
      if (status.status === "completed") {
        // Authenticated fetch is required: opening the API URL loses the Bearer header.
        const size = status.output!.size_bytes;
        if (size > 256 * 1024 * 1024) throw new Error("This file exceeds the browser's 256 MB download limit. Choose a smaller format.");
        progress(null);
        return this.api.downloadJob(job, { signal, expectedSizeBytes: size, timeoutMs: 300_000 });
      }
      await pause(this.pollMs, signal);
    }
    throw new Error("Preparation is taking longer than expected. Try again to check the same job.");
  }
}
