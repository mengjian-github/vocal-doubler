"use client";

/**
 * The Vocal Doubler tool: the file, the settings, the run and the result.
 * Everything runs on the visitor's own device (lib/doubler-engine); nothing
 * is uploaded. The DOM hooks are the tool spec's: data-tool-input on the
 * file input, data-tool-controls on the form, data-tool-primary on the start
 * button, data-tool-output on the result, data-demo-sample / data-demo-run
 * on the sample path.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dropzone, Field, PrimaryAction } from "@/components/Layout";
import { UiStrings } from "@/lib/ui-strings";
import {
  DOUBLER_FORMATS,
  DOUBLER_PRESET_IDS,
  DoublerFormat,
  DoublerPreset,
  DoublerStage,
  outputName,
  registerDoublerEncoders,
  runDoubler,
} from "@/lib/doubler-engine";
import { track } from "@/lib/shipsite-events";

// Encoders are registered when the page loads: WAV and FLAC are ready with
// the page, MP3 on demand; OGG and FLAC never block the first paint.
import "@/lib/encoders";


const FORMAT_LABELS: Record<DoublerFormat, string> = {
  wav: "WAV",
  mp3: "MP3",
};

const PRESET_LABELS: Record<DoublerPreset, string> = {
  soft: "Soft",
  natural: "Natural",
  hard: "Hard",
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
  const [format, setFormat] = useState<DoublerFormat>("wav");
  const [more, setMore] = useState(false);
  const [stage, setStage] = useState<DoublerStage | null>(null);
  const [fraction, setFraction] = useState(0);
  const [result, setResult] = useState<{ url: string; name: string; bytes: number; durationSeconds: number; format: DoublerFormat; peakDb: number; rmsDb: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrls = useRef<string[]>([]);

  // The WAV encoder ships with the page; MP3 is loaded on demand so the first
  // paint stays light (tool spec, bundle rule).
  useEffect(() => {
    let alive = true;
    if (format !== "mp3") return;
    void import("@/lib/mp3-encoder").then(({ encodeMp3 }) => {
      if (alive) registerDoublerEncoders({ mp3: (audio) => encodeMp3(audio.channels, audio.sampleRate) });
    });
    return () => {
      alive = false;
    };
  }, [format]);

  const applyPreset = useCallback((next: DoublerPreset) => {
    setPreset(next);
    setWidth(DOUBLER_PRESET_WIDTH[next]);
  }, []);

  const accept = (picked: File | null) => {
    if (!picked) return;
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
    setResult(null);
  };




  const start = async () => {
    if (!file || stage) return;
    track("task_start", { tool: "vocal-doubler-widen" });
    setStage("decode");
    setFraction(0.04);
    setError(null);
    try {
      const out = await runDoubler(file, { preset: preset ?? "natural", width, format }, (s, f) => {
        setStage(s);
        setFraction(Math.max(0.04, f));
      });
      const url = URL.createObjectURL(new Blob([out.bytes.slice().buffer as ArrayBuffer], { type: out.mimeType }));
      objectUrls.current.push(url);
      setResult({
        url,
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
    } catch (e) {
      const code = e instanceof Error ? e.message : "error";
      const message =
        code === "empty_file" || code === "no_audio"
          ? t.errorRead
          : code === "decode_failed"
            ? t.errorDecode
            : t.errorProcess;
      setError(message);
      setStage(null);
      setFraction(0);
      track("task_error", { tool: "vocal-doubler-widen", reason: code });
    }
  };

  const reset = () => {
    for (const url of objectUrls.current) URL.revokeObjectURL(url);
    objectUrls.current = [];
    setFile(null);
    setResult(null);
    setError(null);
    setStage(null);
    setFraction(0);
    setPlaying(false);
    setPosition(0);
  };

  useEffect(() => {
    return () => {
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
    };
  }, []);

  const trySample = async () => {
    if (!sampleSrc) return;
    const response = await fetch(sampleSrc);
    const blob = await response.blob();
    const picked = new File([blob], sampleName || "sample-vocal.wav", { type: blob.type || "audio/wav" });
    accept(picked);
    setPreset("natural");
    setWidth(45);
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play();
      setPlaying(true);
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const onSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Number(event.target.value);
    setPosition(audio.currentTime);
  };

  const ready = Boolean(file) && !stage;
  const percent = Math.round(fraction * 100);

  return (
    <div
      className="vd-tool"
      id={`${id}-panel`}
      data-capability="vocal-doubler-widen"
      data-operation="tool-spec"
      data-state={stage ? "working" : error ? "error" : result ? "success" : "idle"}
    >
      <form
        className="vd-tool__controls"
        data-tool-controls="vocal-doubler-widen"
        data-state={stage ? "working" : error ? "error" : result ? "done" : file ? "ready" : "empty"}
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
                accept="audio/*,.mp3,.wav,.m4a,.aac,.opus"
                onChange={(event) => accept(event.target.files?.[0] ?? null)}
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
            <button type="button" className="vd-link" data-demo-sample onClick={() => void trySample()}>
              {t.sample}
            </button>
            <span className="vd-sample__hint">{t.sampleHint}</span>
          </p>
        ) : null}

        <div className="vd-settings">
          <Field label={t.preset}>
            <div className="vd-chips" role="radiogroup" aria-label={t.preset}>
              {DOUBLER_PRESET_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={preset === id}
                  className={`vd-chip${preset === id ? " is-on" : ""}`}
                  onClick={() => applyPreset(id)}
                >
                  {PRESET_LABELS[id]}
                </button>
              ))}
            </div>
          </Field>

          <Field label={t.width} htmlFor={`${id}-width`} value={`${width}%`}>
            <input
              id={`${id}-width`}
              className="vd-range"
              type="range"
              min={0}
              max={100}
              step={1}
              value={width}
              aria-valuetext={`${width}%`}
              onChange={(event) => {
                setWidth(Number(event.target.value));
                setPreset(null);
              }}
            />
          </Field>
        </div>

        <details className="vd-more" open={more} onToggle={(event) => setMore((event.target as HTMLDetailsElement).open)}>
          <summary>{t.more}</summary>
          <div className="vd-more__body">
            <Field label={t.format}>
              <div className="vd-chips" role="radiogroup" aria-label={t.format}>
                {DOUBLER_FORMATS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={format === f}
                    className={`vd-chip${format === f ? " is-on" : ""}`}
                    onClick={() => setFormat(f)}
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

        {error ? (
          <p className="vd-field__error" role="alert" data-error={error}>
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
              {FORMAT_LABELS[result.format]} · {(result.bytes / 1024 / 1024).toFixed(1)} MB · {formatDuration(result.durationSeconds)} · peak{" "}
              {result.peakDb.toFixed(1)} dBFS
            </p>
          </div>

          <audio
            ref={audioRef}
            className="vd-result__audio"
            src={result.url}
            controls={false}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => setPosition((event.target as HTMLAudioElement).currentTime)}
            onLoadedMetadata={(event) => setPosition(0)}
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
              {t.download} {FORMAT_LABELS[result.format]}
            </a>
            <button type="button" className="vd-button vd-button--ghost" onClick={reset}>
              {t.again}
            </button>
          </div>

          <p className="vd-result__note">{t.compareHint}</p>
        </div>
      ) : null}
    </div>
  );
}

const DOUBLER_PRESET_WIDTH: Record<DoublerPreset, number> = { soft: 15, natural: 45, hard: 70, wide: 100 };

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
