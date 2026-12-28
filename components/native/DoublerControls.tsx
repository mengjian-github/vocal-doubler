"use client";

/**
 * The Vocal Doubler tool: the file, the settings, the run and the result.
 * Everything runs on the visitor's own device (lib/doubler-engine); nothing
 * is uploaded. The DOM hooks are the tool spec's: data-tool-input on the
 * file input, data-tool-controls on the form, data-tool-primary on the start
 * button, data-tool-output on the result, data-demo-sample / data-demo-run
 * on the sample path.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Dropzone, Field, PrimaryAction } from "@/components/Layout";
import { UiStrings } from "@/lib/ui-strings";
import {
  DOUBLER_FORMATS,
  DOUBLER_PRESET_IDS,
  DoublerFormat,
  DoublerPreset,
  DoublerStage,
  outputName,
  runDoubler,
} from "@/lib/doubler-engine";
import { track } from "@/lib/shipsite-events";

type MonitorMode = "wide" | "dry" | "mono";
const presetSettings = {
  neutral: { delay: 14, cents: 3 }, tight: { delay: 16, cents: 4 },
  natural: { delay: 18, cents: 5 }, wide: { delay: 25, cents: 10 },
};

// Audio never leaves the device. Only a take above the anonymous allowance
// needs to read this site's active file-length entitlement. The tier that
// answered is kept so a paid run can be attributed to the plan that allowed it.
let lastPaidTier: string | null = null;
async function checkLength(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 5400) return false;
  if (seconds <= 300) return true;
  const response = await fetch("/api/pay/plan", {
    redirect: "manual", cache: "no-store", credentials: "same-origin",
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  if (!response || response.status !== 200 || response.redirected) return false;
  const plan = await response.json().catch(() => null);
  if (plan?.status !== "active") return false;
  // The plan endpoint returns both the tier and the file allowance.
  // Keep either billing period, and never promote an unverified response.
  const limit = plan.tier === "creator" || plan.tier === "creator_yearly" || plan.tier === "creator-annual" ? 1800
    : plan.tier === "studio" || plan.tier === "studio_yearly" || plan.tier === "studio-annual" ? 5400 : 0;
  if (!(limit > 0 && plan.limits?.max_file_seconds === limit && seconds <= limit)) return false;
  lastPaidTier = plan.tier;
  return true;
}

const FORMAT_LABELS: Record<DoublerFormat, string> = {
  wav: "WAV",
  mp3: "MP3",
};

const PRESET_LABELS: Record<DoublerPreset, string> = {
  neutral: "Neutral (dry)",
  tight: "Tight",
  natural: "Natural",
  wide: "Wide",
};

const STAGE_LABEL: Record<DoublerStage, string> = {
  decode: "Reading the take",
  mix: "Widening",
  encode: "Encoding",
};

type Props = {
  t: UiStrings;
  /** The tool's own id, the section anchor the page links back to. */
  id?: string;
  /** The real fixture song, when the platform supplies one for this run. */
  sampleSrc?: string | null;
  sampleName?: string;
};

export default function DoublerControls({ t, id = "tool", sampleSrc = null, sampleName = "" }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preset, setPreset] = useState<DoublerPreset | null>("natural");
  const [width, setWidth] = useState(45);
  const [mix, setMix] = useState(50);
  const [delay, setDelay] = useState(18);
  const [cents, setCents] = useState(5);
  const [mode, setMode] = useState<MonitorMode>("wide");
  const [format, setFormat] = useState<DoublerFormat>("wav");
  const [more, setMore] = useState(false);
  const [stage, setStage] = useState<DoublerStage | null>(null);
  const [fraction, setFraction] = useState(0);
  const [result, setResult] = useState<{ url: string; dryUrl: string; dryRms: number; wetRms: number; name: string; bytes: number; durationSeconds: number; format: DoublerFormat; peakDb: number; rmsDb: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lengthLimited, setLengthLimited] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrls = useRef<string[]>([]);

  const revision = useRef(0);
  const modeRef = useRef<MonitorMode>("wide");
  const monitor = useRef<{ ctx: AudioContext; node: GainNode } | null>(null);
  const release = useCallback(() => {
    ++revision.current;
    const audio = audioRef.current;
    if (audio) audio.pause();
    const prev = monitor.current;
    monitor.current = null;
    if (prev) void prev.ctx.close().catch(() => {});
    for (const url of objectUrls.current) URL.revokeObjectURL(url);
    objectUrls.current = [];
  }, []);
  useEffect(() => release, [release]);

  const invalidate = useCallback(() => {
    release();
    setResult(null);
    setError(null);
    setLengthLimited(false);
    setStage(null);
    setFraction(0);
    modeRef.current = "wide";
    setMode("wide");
    setPlaying(false);
    setPosition(0);
  }, [release]);

  const applyPreset = (next: DoublerPreset) => {
    invalidate();
    setPreset(next);
    setWidth(DOUBLER_PRESET_WIDTH[next]);
    setDelay(presetSettings[next].delay);
    setCents(presetSettings[next].cents);
    setMix(50);
  };

  const fileSource = useRef<"own" | "sample">("own");
  const firstPaidReported = useRef(false);

  const accept = (picked: File | null) => {
    if (!picked) return;
    fileSource.current = "own";
    invalidate();
    setFile(null);
    if (!picked.type.startsWith("audio/") && !/\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(picked.name)) {
      setFileError(t.errorRead);
      return;
    }
    if (picked.size > 100 * 1024 * 1024) {
      setFileError(t.errorTooLarge);
      return;
    }
    setFileError(null);
    setError(null);
    setFile(picked);
  };

  const start = async () => {
    if (!file || stage) return;
    invalidate();
    const key = revision.current;
    lastPaidTier = null;
    track("task_start", { tool: "vocal-doubler-widen", source: fileSource.current });
    setStage("decode");
    setFraction(0.04);
    setError(null);
    try {
      const out = await runDoubler(file, { preset: preset ?? "natural", width, format, mix, delayMs: delay, detune: cents }, (s, f) => {
        if (key !== revision.current) return;
        setStage(s);
        setFraction(Math.max(0.04, f));
      }, checkLength);
      if (key !== revision.current) return;
      const url = URL.createObjectURL(new Blob([out.bytes.slice().buffer as ArrayBuffer], { type: out.mimeType }));
      const dryUrl = URL.createObjectURL(file);
      objectUrls.current.push(url, dryUrl);
      setResult({
        url, dryUrl, dryRms: out.sample.dryRms, wetRms: out.sample.wetRms,
        name: outputName(file.name, out.sample.format),
        bytes: out.bytes.length,
        durationSeconds: out.sample.durationSeconds,
        format: out.sample.format,
        peakDb: out.sample.peakDb,
        rmsDb: out.sample.rmsDb,
      });
      setStage(null);
      setFraction(0);
      track("task_complete", { tool: "vocal-doubler-widen", format: out.sample.format });
      if (fileSource.current === "own") {
        // orq_rivd9jg1wc: a distinct "used the tool" event — the visitor ran the
        // tool on their own audio (not a sample replay, not a page view).
        track("used_tool", { tool: "vocal-doubler-widen" });
        const paidSeconds = lastPaidTier && out.sample.durationSeconds > 300;
        if (paidSeconds && !firstPaidReported.current) {
          firstPaidReported.current = true;
          track("first_paid_use", { plan: lastPaidTier ?? "creator" });
        }
      }
    } catch (e) {
      if (key !== revision.current) return;
      const code = e instanceof Error ? e.message : "error";
      if (code === "length_limit") {
        // A plan limit at the start button is a paywall moment (pricing.md LimitCard),
        // not a broken-tool error state.
        setLengthLimited(true);
        setStage(null);
        setFraction(0);
        return;
      }
      const message =
        code === "length_limit" ? t.errorLength :
        code === "encoder_unavailable" ? t.errorLoadEncoder :
        code === "empty_file" || code === "no_audio"
          ? t.errorRead
          : code === "decode_failed"
            ? t.errorDecode
            : t.errorProcess;
      setError(message);
      setStage(null);
      setFraction(0);
      track("task_error", { tool: "vocal-doubler-widen", reason: code === "length_limit" ? "length_limit" : "processing_failed" });
    }
  };

  const reset = () => {
    invalidate();
    setFile(null);
    setFileError(null);
  };

  const trySample = async () => {
    if (!sampleSrc) return;
    invalidate();
    const key = revision.current;
    try {
      const src = new URL(sampleSrc, location.origin);
      if (src.origin !== location.origin) throw new Error("unsupported_sample");
      const response = await fetch(src, { redirect: "manual" });
      if (!response.ok || response.redirected) throw new Error("missing_sample");
      const blob = await response.blob();
      if (key !== revision.current) return;
      accept(new File([blob], sampleName || "sample-vocal.wav", { type: blob.type || "audio/wav" }));
      applyPreset("natural");
      fileSource.current = "sample";
      track("sample_replay", { tool: "vocal-doubler-widen" });
    } catch {
      if (key === revision.current) setError(t.errorRead);
    }
  };

  const play = async (next: MonitorMode) => {
    const audio = audioRef.current;
    if (!audio || !result) return;
    const key = revision.current;
    try {
      if (!monitor.current) {
        const ctx = new AudioContext();
        const node = ctx.createGain();
        ctx.createMediaElementSource(audio).connect(node).connect(ctx.destination);
        monitor.current = { ctx, node };
      }
      const { ctx, node } = monitor.current;
      node.channelCountMode = "explicit";
      node.channelInterpretation = "speakers";
      node.channelCount = next === "mono" ? 1 : 2;
      const target = Math.min(result.dryRms, result.wetRms);
      node.gain.value = target > 0 ? target / (next === "dry" ? result.dryRms : result.wetRms) : 1;
      await ctx.resume();
      if (key === revision.current && modeRef.current === next) await audio.play();
    } catch (e) {
      if (key === revision.current && !(e instanceof DOMException && e.name === "AbortError")) setError(t.errorDecode);
    }
  };

  const changeMode = (next: MonitorMode) => {
    const audio = audioRef.current;
    if (!audio || !result || next === mode) return;
    const at = audio.currentTime;
    const resume = !audio.paused;
    audio.pause();
    if ((mode === "dry") !== (next === "dry")) {
      audio.src = next === "dry" ? result.dryUrl : result.url;
      audio.currentTime = at;
    }
    modeRef.current = next;
    setMode(next);
    if (resume) void play(next);
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void play(mode);
    else audio.pause();
  };

  const onSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Number(event.target.value);
    setPosition(audio.currentTime);
  };

  const ready = Boolean(file) && !stage;
  const percent = Math.round(fraction * 100);
  const verdict = mix === 0 || width === 0 ? t.verdictMono : t.verdictStereo;

  return (
    <div
      className="vd-tool"
      id={`${id}-panel`}
      data-capability="vocal-doubler-widen"
      data-operation="tool-spec"
      data-state={stage ? "working" : (error || fileError || lengthLimited) ? "error" : result ? "success" : "idle"}
    >
      <form
        className="vd-tool__controls"
        data-tool-controls="vocal-doubler-widen"
        data-state={stage ? "working" : (error || fileError) ? "error" : result ? "done" : file ? "ready" : "empty"}
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <div
          className="vd-drop-wrap"
          data-doubler-file={file ? file.name : ""}
          data-doubler-state={file ? "ready" : "empty"}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            accept(event.dataTransfer.files?.[0] ?? null);
          }}
        >
          <Dropzone
            over={over}
            choose={t.choose}
            file={
              <input
                id={`${id}-file`}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.aac,.opus,.ogg,.flac"
                onChange={(event) => {
                  accept(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
                data-tool-input="source"
              />
            }
          >
            <span className="vd-dropzone__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" strokeLinecap="round" />
              </svg>
            </span>
            <span className="vd-dropzone__title">{file ? file.name : t.uploadTitle}</span>
            {file ? <span className="vd-dropzone__meta">{(file.size / 1024 / 1024).toFixed(1)} MB</span> : null}
            {fileError ? (
              <span className="vd-field__error" role="alert">
                {fileError}
              </span>
            ) : null}
          </Dropzone>
        </div>

        {sampleSrc ? (
          <p className="vd-sample">
            <button type="button" className="vd-link" data-demo-sample data-shipsite-example onClick={() => void trySample()}>
              {t.sample}
            </button>
            <span className="vd-sample__hint">{t.sampleHint}</span>
          </p>
        ) : null}

        <details className="vd-more" open={more} onToggle={(event) => {
          const open = (event.target as HTMLDetailsElement).open;
          setMore(open);
          if (open) track("expand_options", { tool: "vocal-doubler-widen" });
        }}>
          <summary>{t.more}</summary>
          <div className="vd-more__body">
            <div className="vd-settings">
              <Field label={t.preset}>
                <select
                  className="vd-select"
                  data-tool-input="preset"
                  aria-label={t.preset}
                  value={preset ?? "natural"}
                  onChange={(event) => applyPreset(event.target.value as DoublerPreset)}
                >
                  {DOUBLER_PRESET_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {PRESET_LABELS[pid]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label={t.width} htmlFor={`${id}-width`} value={`${width}%`}>
                <input
                  id={`${id}-width`}
                  className="vd-range"
                  type="range"
                  data-tool-input="width"
                  min={0}
                  max={100}
                  step={1}
                  value={width}
                  aria-valuetext={`${width}%`}
                  onChange={(event) => {
                    invalidate();
                    setWidth(Number(event.target.value));
                  }}
                />
              </Field>
            </div>
            <Field label={t.mix} htmlFor={id + "-mix"} value={mix + "%"}>
              <input id={id + "-mix"} data-mix data-tool-input="wet" className="vd-range" type="range" min={0} max={100} value={mix} aria-valuetext={`${mix}%`}
                onChange={e => { invalidate(); setMix(Number(e.target.value)); }} />
            </Field>
            <Field label={t.delay} htmlFor={id + "-delay"} value={delay + " ms"}>
              <input id={id + "-delay"} data-delay data-tool-input="delay-ms" className="vd-range" type="range" min={8} max={35} value={delay} aria-valuetext={`${delay} ms`}
                onChange={e => { invalidate(); setDelay(Number(e.target.value)); }} />
            </Field>
            <Field label={t.detune} htmlFor={id + "-detune"} value={cents + " ct"}>
              <input id={id + "-detune"} data-detune data-tool-input="detune-cents" className="vd-range" type="range" min={0} max={12} value={cents} aria-valuetext={`${cents} cents`}
                onChange={e => { invalidate(); setCents(Number(e.target.value)); }} />
            </Field>
            <Field label={t.format}>
              <div className="vd-chips" role="radiogroup" aria-label={t.format}>
                {DOUBLER_FORMATS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={format === f}
                    className={`vd-chip${format === f ? " is-on" : ""}`}
                    onClick={() => { if (format !== f) { invalidate(); setFormat(f); } }}
                  >
                    {FORMAT_LABELS[f]}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </details>

        <PrimaryAction
          type="submit"
          data-jtbd-action
          data-tool-primary="vocal-doubler-widen"
          data-demo-run
          aria-disabled={ready ? undefined : "true"}
          aria-busy={stage ? "true" : undefined}
          disabled={false}
          className={ready ? "" : "is-not-ready"}
          onClick={(event) => {
            if (!ready) {
              event.preventDefault();
              setError(t.errorNoAudio);
              document.getElementById(`${id}-file`)?.focus();
            }
          }}
        >
          {stage ? `${t.working} ${percent}%` : ready ? t.start : t.startNotReady}
        </PrimaryAction>

        {stage ? (
          <div className="vd-progress" role="progressbar" aria-label={t.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span className="vd-progress__bar" style={{ width: `${percent}%` }} />
            <span className="vd-progress__text">{STAGE_LABEL[stage]}</span>
          </div>
        ) : null}

        {lengthLimited ? (
          <section
            className="vd-limit"
            data-shipsite-paywall
            data-shipsite-moment="limit"
            data-shipsite-offer="creator"
            data-limit="length_limit"
            aria-label="Free take length limit"
          >
            <div role="alert" data-tool-error data-tool-output="vocal-doubler-widen">
              <p className="vd-limit__title">This take is over the free 5:00 limit.</p>
              <p className="vd-limit__body">
                {t.errorLength} Free processing covers takes up to 5:00 (300 seconds) on your device.
                Creator covers takes up to 30:00 and Studio up to 90:00, with audio still processed only in your browser.
              </p>
            </div>
            <div className="vd-limit__actions">
              <a
                className="vd-button vd-button--primary"
                href="/api/pay/checkout?plan=creator"
                data-shipsite-checkout
                data-shipsite-cta
                data-shipsite-moment="limit"
              >
                Get Creator — $8/month, takes up to 30:00
              </a>
            </div>
            <p className="vd-limit__free">
              To stay free, choose a take of 5:00 (300 seconds) or less, or sign in to an active Creator or Studio plan for longer takes.{" "}
              <button type="button" className="vd-link" onClick={() => setLengthLimited(false)}>
                Dismiss
              </button>
            </p>
          </section>
        ) : null}

        {error ? (
          <p className="vd-field__error" role="alert" data-error={error} data-tool-error data-tool-output="vocal-doubler-widen">
            {error}{" "}
            <button type="button" className="vd-link" onClick={() => setError(null)}>
              {t.errorRetry}
            </button>
          </p>
        ) : null}
      </form>

      {result ? (
        <div className="vd-result" data-tool-output="vocal-doubler-widen" data-state="done">
          <div className="vd-result__head">
            <h2 className="vd-result__title">{t.resultTitle}</h2>
            <p className="vd-result__meta">
              {verdict} · {FORMAT_LABELS[result.format]} · {(result.bytes / 1024 / 1024).toFixed(1)} MB · {formatDuration(result.durationSeconds)} · peak{" "}
              {result.peakDb.toFixed(1)} dBFS
            </p>
          </div>

          <div className="vd-chips" role="group" aria-label={t.listen}>
            {(["dry", "wide", "mono"] as const).map(choice => (
              <button key={choice} type="button" data-compare={choice} aria-pressed={mode === choice}
                className={mode === choice ? "vd-chip is-on" : "vd-chip"}
                onClick={() => changeMode(choice)}>{t[choice]}</button>
            ))}
          </div>
          <audio
            key={result.url}
            data-mode={mode}
            ref={audioRef}
            className="vd-result__audio"
            src={mode === "dry" ? result.dryUrl : result.url}
            controls={false}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => setPosition((event.target as HTMLAudioElement).currentTime)}
            onLoadedMetadata={event => setPosition(event.currentTarget.currentTime)}
          />
          <div className="vd-player">
            <button type="button" className="vd-player__button" aria-label={playing ? t.pause : t.play} onClick={togglePlay}>
              {playing ? (
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                  <path d="M8 5.5v13a1 1 0 0 0 1.5.87l11-6.5a1 1 0 0 0 0-1.74l-11-6.5A1 1 0 0 0 8 5.5Z" />
                </svg>
              )}
            </button>
            <input
              className="vd-player__seek"
              type="range"
              min={0}
              max={Math.max(1, result.durationSeconds)}
              step={0.1}
              value={Math.min(position, result.durationSeconds)}
              aria-label={t.seek}
              aria-valuetext={`${formatDuration(position)} / ${formatDuration(result.durationSeconds)}`}
              onChange={onSeek}
            />
            <span className="vd-player__time">
              {formatDuration(position)} / {formatDuration(result.durationSeconds)}
            </span>
          </div>

          <div className="vd-result__actions">
            <a className="vd-button vd-button--primary" href={result.url} download={result.name} data-shipsite-download={result.format}>
              {t.download} stereo {FORMAT_LABELS[result.format]}
            </a>
            <button type="button" className="vd-button vd-button--ghost" onClick={reset}>
              {t.again}
            </button>
          </div>

          <p className="vd-result__note">{t.compareHint}</p>

          {fileSource.current === "own" ? (
            <p className="vd-result__feedback">
              How did the doubled vocal sound?{" "}
              <a className="vd-link" href="/contact/">Send feedback</a>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const DOUBLER_PRESET_WIDTH: Record<DoublerPreset, number> = { neutral: 8, tight: 25, natural: 45, wide: 100 };

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
