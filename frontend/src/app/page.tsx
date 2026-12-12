"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { MediaApi } from "@/lib/api/media.ts";
import { formatDuration, formatFileSize, jobAnnouncement, jobStateLabel } from "@/lib/ui.ts";
import { MediaWorkflow, MP3_BITRATES, availableFormats, buildSelection, type OutputFormat } from "@/lib/workflow.ts";

type IconName = "download" | "link" | "upload" | "video" | "audio" | "check" | "lock" | "close";
function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  const paths: Record<IconName, ReactNode> = {
    download: <><path d="M12 3v12m-5-5 5 5 5-5" /><path d="M4 15v5h16v-5" /></>,
    link: <><path d="m10 13 4-4" /><path d="m8 15-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 3 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 0)" /></>,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5" /><path d="M4 15v5h16v-5" /></>,
    video: <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="m10 9 5 3-5 3Z" /></>,
    audio: <><path d="M9 18V5l11-2v13M9 8l11-2" /><ellipse cx="6" cy="18" rx="3" ry="3" /><ellipse cx="17" cy="16" rx="3" ry="3" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></>,
    close: <path d="m6 6 12 12M6 18 18 6" />,
  };
  return <svg className={`icon ${className}`} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

const formatHelp: Record<OutputFormat, string> = { mp4: "Video + audio", m4a: "AAC audio", mp3: "Universal audio", original: "Source audio" };
const stages: Record<string, string> = { queued: "Waiting for an available worker", acquiring: "Getting your media", inspecting: "Checking your media", processing: "Preparing your file", converting: "Making it your format", finalizing: "Adding the finishing touches", completed: "Ready to save" };

export default function Home() {
  const workflow = useMemo(() => new MediaWorkflow(new MediaApi()), []);
  const state = useSyncExternalStore(workflow.subscribe, workflow.getSnapshot, workflow.getSnapshot);
  const [editingSource, setEditingSource] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(1);
  const step = state.job ? 3 : state.inspection && !editingSource ? 2 : 1;
  useEffect(() => { workflow.mount(); return () => workflow.dispose(); }, [workflow]);
  useEffect(() => {
    if (previousStep.current !== step) heading.current?.focus({ preventScroll: true });
    previousStep.current = step;
  }, [step]);

  const formats = state.inspection ? availableFormats(state.inspection) : [];
  const selection = buildSelection(state);
  const lifecycle = state.status?.status ?? (state.job ? "queued" : null);
  const active = !state.resultIssue && (lifecycle === "queued" || lifecycle === "processing");
  const downloadReady = lifecycle === "completed" && !!state.status?.output && !state.resultIssue;
  const title = state.inspection?.media?.title ?? state.inspection?.platform_inspection?.title ?? state.file?.name ?? "Your media";
  const duration = state.inspection?.media?.duration_seconds ?? state.inspection?.platform_inspection?.duration_seconds ?? null;
  const platform = state.inspection?.platform;
  const platformLabel = platform === "youtube" ? "YouTube" : platform === "instagram" ? "Instagram" : platform === "facebook" ? "Facebook" : platform === "x" ? "X / Twitter" : state.mode === "file" ? "Local file" : "Direct media";
  const reset = () => { setEditingSource(false); workflow.startOver(); };

  return <div className="site-shell">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="site-header"><div className="header-inner">
      <a className="brand" href="#main-content" aria-label="Media Downloader home"><span className="brand-mark"><Icon name="download" /></span><span>media<span className="brand-light">downloader</span><span className="brand-period">.</span></span></a>
      <nav aria-label="Main navigation"><a href="#how-it-works">How it works</a><a href="#supported">Supported platforms</a></nav>
      <span className="header-tag">A simpler way to save</span>
    </div></header>

    <main id="main-content">
      <div className="workspace">
        <section className="hero" aria-labelledby="hero-title">
          <p className="eyebrow"><span className="eyebrow-symbol">✳</span> YOUR MEDIA. YOUR WAY.</p>
          <h1 id="hero-title">Keep the <span>good stuff.</span></h1>
          <p className="hero-lead">From your feed to your files. Save the videos you love,<br className="desktop-break" /> in the quality and format that work for you.</p>
          <div className="hero-ornament ornament-video" aria-hidden="true"><span className="ornament-caption">FOR THE REWATCH</span><div className="media-tile"><Icon name="video" /><span>.mp4</span><span className="tile-dot" /></div></div>
          <div className="hero-ornament ornament-audio" aria-hidden="true"><span className="ornament-caption">TAKE IT WITH YOU</span><div className="media-tile"><Icon name="audio" /><span>.mp3</span><span className="tile-dot" /></div></div>
        </section>

        <section className="download-panel" aria-label="Media download tool" id="downloader">
          <ol className="stepper" aria-label="Download steps">
            {["Add media", "Choose format", "Download"].map((label, index) => <li key={label} data-state={step === index + 1 ? "current" : step > index + 1 ? "done" : "upcoming"} aria-current={step === index + 1 ? "step" : undefined}>
              <span className="step-number">{step > index + 1 ? <Icon name="check" /> : `0${index + 1}`}</span><span>{label}</span>
            </li>)}
          </ol>

          <div className="panel-content" key={step}>
            {step === 1 && <>
              <div className="panel-heading"><div><h2 ref={heading} tabIndex={-1}>Start with something good.</h2><p>Drop in a link. We’ll take it from here.</p></div><span className="heading-icon"><Icon name="link" /></span></div>
              <fieldset className="source-modes" disabled={state.inspecting || state.submitting}><legend className="sr-only">Source type</legend>
                <div className="source-tabs">{(["url", "file"] as const).map(mode => <label className="source-tab" key={mode} data-selected={state.mode === mode}>
                  <input type="radio" name="source-mode" checked={state.mode === mode} onChange={() => workflow.setMode(mode)} /><Icon name={mode === "url" ? "link" : "upload"} />{mode === "url" ? "Paste a link" : "Upload a file"}
                </label>)}</div>
              </fieldset>
              <form onSubmit={event => { event.preventDefault(); setEditingSource(false); void workflow.inspect(); }}>
                {state.mode === "url" ? <div className="field-block">
                  <label htmlFor="media-url" className="field-label">Video link</label>
                  <div className="url-field"><Icon name="link" /><input id="media-url" type="url" inputMode="url" autoComplete="url" placeholder="Paste your video link here…" value={state.url} disabled={state.inspecting} onChange={event => workflow.setUrl(event.target.value)} aria-describedby={state.error ? "source-help source-error" : "source-help"} aria-invalid={!!state.error} />
                    {state.url && !state.inspecting && <button type="button" className="icon-button" aria-label="Clear link" onClick={() => workflow.clearSource()}><Icon name="close" /></button>}</div>
                  <p className="field-help" id="source-help">YouTube, Instagram, Facebook, X, or an approved direct media link.</p>
                </div> : <div className="field-block">
                  <label className="upload-zone" htmlFor="media-file"><span className="upload-icon"><Icon name="upload" /></span><strong>{state.file?.name ?? "Choose a video or audio file"}</strong><span>{state.file ? formatFileSize(state.file.size) : "Browse your device · up to 512 MB"}</span>
                    <input id="media-file" type="file" accept="video/*,audio/*" disabled={state.inspecting} onChange={event => workflow.setFile(event.target.files?.[0] ?? null)} aria-describedby={state.error ? "file-help source-error" : "file-help"} aria-invalid={!!state.error} /></label><p className="field-help" id="file-help">Convert your own media to a different quality or format.</p>
                </div>}
                {state.error && <p id="source-error" className="notice notice-error" role="alert">{state.error}</p>}
                <div className="action-row"><button type="submit" className="button button-primary button-full" disabled={state.inspecting}>{state.inspecting ? <><span className="button-spinner" />Finding your media…</> : <><Icon name="download" />Find download options</>}</button></div>
              </form>
              {state.inspecting ? <div className="inspection-status" role="status"><span>Checking the link and available qualities. This can take up to a minute.</span><button className="text-button" onClick={() => workflow.cancelInspection()}>Cancel</button></div> : <p className="panel-footnote"><Icon name="lock" />No account needed. Just your link and a little magic.</p>}
              {editingSource && state.inspection && <button className="text-button return-button" onClick={() => setEditingSource(false)}>Return to format options</button>}
            </>}

            {step === 2 && state.inspection && <>
              <div className="panel-heading"><div><h2 id="inspection-heading" ref={heading} tabIndex={-1}>Make it yours.</h2><p>A great video deserves the right format.</p></div><span className="heading-icon"><Icon name="video" /></span></div>
              <div className="source-summary"><span className="source-art"><Icon name={state.inspection.video_options.length ? "video" : "audio"} /></span><div className="source-summary-copy"><h3>{title}</h3><p>{platformLabel}<span>·</span>{formatDuration(duration)}</p></div><button type="button" className="text-button" disabled={state.submitting} onClick={() => setEditingSource(true)}>Change</button></div>
              {formats.length ? <>
                <fieldset className="format-fieldset" disabled={state.submitting}><legend>Save as</legend><div className="format-grid">
                  {formats.map(format => <label className="format-option" key={format} data-selected={state.format === format}><input type="radio" name="output-format" value={format} checked={state.format === format} onChange={() => workflow.chooseFormat(format)} /><span className="format-top"><Icon name={format === "mp4" ? "video" : "audio"} /><span className="selection-check">{state.format === format && <Icon name="check" />}</span></span><span className="format-name">{format === "original" ? "Original" : format.toUpperCase()}</span><span className="format-help">{formatHelp[format]}</span></label>)}
                </div></fieldset>
                {state.format === "mp4" && <div className="quality-row"><div><label htmlFor="resolution" className="field-label">Video quality</label><p className="field-help">The details make the difference.</p></div><select id="resolution" value={state.resolution ?? ""} disabled={state.submitting} onChange={event => workflow.chooseResolution(Number(event.target.value))}>{state.inspection.video_options.map(option => <option key={option.resolution} value={option.resolution}>{option.resolution}p{option.resolution >= 2160 ? " · 4K" : option.resolution >= 1440 ? " · 2K" : option.resolution === 1080 ? " · Full HD" : option.resolution === 720 ? " · HD" : ""}</option>)}</select></div>}
                {state.format === "mp3" && <div className="quality-row"><div><label htmlFor="bitrate" className="field-label">Audio quality</label><p className="field-help">Higher bitrate, richer sound.</p></div><select id="bitrate" value={state.bitrate} disabled={state.submitting} onChange={event => workflow.chooseBitrate(Number(event.target.value))}>{MP3_BITRATES.map(bitrate => <option key={bitrate} value={bitrate}>{bitrate} kbps</option>)}</select></div>}
                {(state.format === "m4a" || state.format === "original") && <p className="quality-note">{state.format === "original" ? "Your source audio, kept in its original format." : "Clean, compact AAC audio. No extra settings needed."}</p>}
                {state.error && <p className="notice notice-error" role="alert">{state.error}</p>}
                <div className="output-action"><button className="button button-primary button-full" disabled={state.submitting || !selection} onClick={() => void workflow.submit()}>{state.submitting ? <><span className="button-spinner" />Preparing…</> : <><Icon name="download" />Prepare download</>}</button></div>
                <p className="panel-footnote"><Icon name="lock" />Keep this tab open while we prepare your file.</p>
              </> : <><p className="notice">This source has no supported download formats.</p><button className="button button-secondary" onClick={() => setEditingSource(true)}>Try another source</button></>}
            </>}

            {step === 3 && <>
              <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{jobAnnouncement(state)}</p>
              <div className="result-hero"><div className={`result-icon ${downloadReady ? "is-ready" : active ? "is-processing" : "is-stopped"}`}><Icon name={downloadReady ? "check" : active ? "download" : "close"} /></div>
                <span className="state-badge" data-tone={downloadReady ? "success" : active ? "neutral" : "error"}>{jobStateLabel(state)}</span>
                <h2 id="job-heading" ref={heading} tabIndex={-1}>{downloadReady ? "Good to go." : active ? "A little prep. A great file." : lifecycle === "cancelled" ? "Download cancelled." : "Let’s try that again."}</h2>
                <p>{downloadReady ? "Your file is ready. Make some room in your library." : active ? "We’re getting everything ready. Keep this tab open." : "You can reuse this source or start with a new link."}</p>
              </div>
              <div className="source-summary result-source"><span className="source-art"><Icon name={state.format === "mp4" ? "video" : "audio"} /></span><div className="source-summary-copy"><h3>{title}</h3><p>{state.format?.toUpperCase()}{state.format === "mp4" && <> <span>·</span> {state.resolution}p</>}{state.status?.output && <> <span>·</span> {formatFileSize(state.status.output.size_bytes)}</>}</p></div></div>
              {active && <div className="progress-block"><div className="progress-label"><span>{stages[state.status?.stage ?? "queued"] ?? "Preparing your file"}</span><strong>{state.status?.progress == null ? "Working…" : `${state.status.progress}%`}</strong></div><progress max={100} value={state.status?.progress ?? undefined} aria-label="Download preparation progress" />
                <p className="field-help">{state.status && state.status.attempt > 1 ? `Trying again · attempt ${state.status.attempt}` : "You can leave this tab in the background."}</p></div>}
              {lifecycle === "failed" && <p className="notice notice-error" role="alert">{state.status?.error?.message ?? "We couldn’t prepare this file. Please try again."}</p>}
              {state.cancelling && <p className="notice" role="status">Stopping your download…</p>}
              {state.error && <p className="notice notice-error" role="alert">{state.error}</p>}
              {state.resultIssue && !state.downloadError && <p className="notice notice-error" role="alert">This result is no longer available. Start a new download.</p>}
              {state.downloadError && <p className="notice notice-error" role="alert">{state.downloadError}</p>}
              {state.pollingError && <p className="notice notice-error" role="alert">{state.pollingError}</p>}
              <div className="job-actions">
                {downloadReady && <button className="button button-primary button-full" disabled={state.downloading} onClick={() => void workflow.download()}>{state.downloading ? <><span className="button-spinner" />Saving your file…</> : <><Icon name="download" />Download {state.format?.toUpperCase()}</>}</button>}
                {active && <button className="button button-secondary button-full" disabled={state.cancelling} onClick={() => void workflow.cancel()}>{state.cancelling ? "Cancelling…" : "Cancel download"}</button>}
                {state.pollingStopped && active && <button className="text-button" onClick={() => workflow.retryStatus()}>Retry status updates</button>}
                {!active && !downloadReady && state.inspection && <button className="button button-secondary button-full" onClick={() => { setEditingSource(false); workflow.reuseSource(); }}>Try the same source</button>}
                {!active && <button className="text-button start-another" onClick={reset}>Download something else</button>}
              </div>
              {state.downloadedFilename && !state.downloadError && <p className="saved-message" role="status"><Icon name="check" />Your download has started.</p>}
              {downloadReady && <p className="panel-footnote">Available until {new Date(state.status!.expires_at).toLocaleString()}. Keep this tab open to retain access.</p>}
            </>}
          </div>
          <div className="panel-bottom"><span><Icon name="video" />Video &amp; audio</span><span className="bottom-divider" /><span>Your quality, your choice</span><span className="panel-spark">✳</span></div>
        </section>

        <section className="platforms" id="supported" aria-label="Supported platforms"><p>GOOD CONTENT COMES FROM EVERYWHERE</p><div className="platform-list"><span><svg viewBox="0 0 24 24" className="icon" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="4" fill="currentColor" /><path d="m10 9 5 3-5 3" fill="var(--canvas)" /></svg>YouTube</span><span><svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>Instagram</span><span><b className="facebook-icon" aria-hidden="true">f</b>Facebook</span><span><b className="x-icon" aria-hidden="true">𝕏</b>Twitter / X</span></div><p className="platform-note">Public posts only. Availability depends on the platform.</p></section>
      </div>

      <section className="how-section" id="how-it-works"><div className="how-heading"><p className="eyebrow">LESS FRICTION. MORE FREEDOM.</p><h2>A shorter route to saved.</h2><p>Three small steps. One file worth keeping.</p></div><div className="how-grid">
        <article><span className="how-icon"><Icon name="link" /></span><h3>Find your inspiration.</h3><p>Copy a public video link, or bring a file from your own collection.</p></article>
        <article><span className="how-icon"><Icon name="video" /></span><h3>Pick your perfect fit.</h3><p>Choose your video quality, or keep just the audio. It’s your call.</p></article>
        <article><span className="how-icon"><Icon name="download" /></span><h3>Give it a home.</h3><p>We prepare your file. You save it to your device. Simple as that.</p></article>
      </div></section>
      <section className="faq-section" aria-labelledby="faq-heading"><h2 id="faq-heading">A few things to know.</h2><div className="faq-list"><details><summary>Which links can I download?</summary><p>Public, single-video posts from YouTube, Instagram, Facebook, and X, plus approved direct HTTPS media links. Some public posts may be unavailable because of platform restrictions. Private posts, sign-in protected videos, playlists, live streams, and DRM content aren’t supported.</p></details><details><summary>Can I save just the audio?</summary><p>Yes. Choose MP3 or M4A when an audio track is available. Local files may also offer their original audio format.</p></details><details><summary>Why should I keep this tab open?</summary><p>Your download access stays in this tab. Refreshing or closing it loses access to the current job. Files are temporary, so save your result once it’s ready.</p></details></div></section>
    </main>
    <footer className="site-footer"><span className="footer-brand">Made for your media<span>.</span></span><p>Only save media you own or have permission to use.</p><a href="#downloader">Back to downloader</a></footer>
  </div>;
}
