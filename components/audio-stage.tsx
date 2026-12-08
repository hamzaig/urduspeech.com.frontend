"use client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { previewCueAt, type PreviewCue } from "@/lib/caption-preview";
import { loadWaveform, WAVEFORM_BARS } from "@/lib/audio-waveform";

const SKIP_SECONDS = 5;
const SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;
const URDU_SCRIPT = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds || 0)),
    h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) (ref as { current: T | null }).current = value;
}

/**
 * The audio-only preview: a waveform to seek on, the caption intervals under
 * it, the caption at the playhead, and play/skip/speed/mute controls.
 */
export function AudioStage({
  src,
  label,
  cues,
  lines,
  playerRef,
  onTimeUpdate,
  onError,
  onLoadedMetadata,
}: {
  src: string;
  label: string;
  cues?: readonly PreviewCue[];
  lines?: readonly string[];
  playerRef?: Ref<HTMLMediaElement>;
  onTimeUpdate?: (ms: number) => void;
  onError?: () => void;
  onLoadedMetadata?: (media: HTMLMediaElement) => void;
}) {
  const media = useRef<HTMLAudioElement | null>(null);
  const setMedia = useCallback(
    (element: HTMLAudioElement | null) => {
      media.current = element;
      assignRef(playerRef, element);
    },
    [playerRef],
  );
  const [playing, setPlaying] = useState(false),
    [muted, setMuted] = useState(false),
    [at, setAt] = useState(0),
    [length, setLength] = useState(0),
    [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1),
    [peaks, setPeaks] = useState<{ src: string; bars: number[] | null }>();

  useEffect(() => {
    let live = true;
    void loadWaveform(src).then((bars) => {
      if (live) setPeaks({ src, bars });
    });
    return () => {
      live = false;
    };
  }, [src]);
  const bars = peaks?.src === src ? peaks.bars : undefined;

  useEffect(() => {
    const element = media.current;
    if (!element) return;
    const sync = () => {
      setPlaying(!element.paused);
      setMuted(element.muted);
      setAt(element.currentTime);
      setLength(Number.isFinite(element.duration) ? element.duration : 0);
    };
    const events = [
      "play",
      "pause",
      "timeupdate",
      "seeked",
      "loadedmetadata",
      "durationchange",
      "volumechange",
      "ended",
    ];
    events.forEach((name) => element.addEventListener(name, sync));
    sync();
    return () =>
      events.forEach((name) => element.removeEventListener(name, sync));
  }, [src]);

  // `timeupdate` fires about four times a second; follow the playhead per
  // frame while playing so the waveform and caption move smoothly.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      if (media.current) setAt(media.current.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    if (media.current) media.current.playbackRate = speed;
  }, [speed, src]);

  const progress = length ? Math.min(1, at / length) : 0;
  const wave = useMemo(() => {
    if (!bars?.length) return "";
    const step = (WAVEFORM_BARS * 2) / bars.length;
    return bars
      .map((peak, i) => {
        const half = Math.max(0.8, peak * 29);
        const x = (i * step + step / 2).toFixed(1);
        return `M${x} ${(32 - half).toFixed(1)}V${(32 + half).toFixed(1)}`;
      })
      .join("");
  }, [bars]);
  const intervals = useMemo(() => {
    if (!cues?.length || !length) return "";
    const scale = 1 / length; // 1000 viewBox units over the duration in ms
    return cues
      .map(({ startMs, endMs }) => {
        const x = Math.max(0, Math.min(1000, startMs * scale));
        const end = Math.max(x, Math.min(1000, endMs * scale));
        const gap = Math.min(2, (end - x) / 3);
        return `M${x.toFixed(2)} 3H${(end - gap).toFixed(2)}`;
      })
      .join(" ");
  }, [cues, length]);

  const active = cues?.length ? previewCueAt(cues, at * 1000) : undefined;
  const caption = (
    active ? active.text.split("\n") : cues?.length ? [] : (lines ?? [])
  ).filter((line) => line.trim());

  const seekTo = (seconds: number) => {
    const element = media.current;
    if (!element) return;
    const next = Math.max(
      0,
      Math.min(length || element.duration || 0, seconds),
    );
    element.currentTime = next;
    setAt(next);
  };
  const toggle = () => {
    const element = media.current;
    if (element?.paused) void element.play().catch(() => {});
    else element?.pause();
  };

  return (
    <div className="audio-stage">
      <audio
        key={src}
        ref={setMedia}
        className="audio-stage-media"
        aria-label={label}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => onLoadedMetadata?.(e.currentTarget)}
        onTimeUpdate={(e) => onTimeUpdate?.(e.currentTarget.currentTime * 1000)}
        onError={onError}
      />
      <div
        className="audio-stage-caption"
        aria-live="off"
        data-empty={caption.length === 0 || undefined}
      >
        {caption.length ? (
          caption.map((line, i) => (
            <p
              key={i}
              dir="auto"
              className={URDU_SCRIPT.test(line) ? "is-urdu" : undefined}
            >
              {line}
            </p>
          ))
        ) : (
          <p className="audio-stage-hint">
            {cues?.length
              ? "No caption at this moment"
              : "Captions will show here while the audio plays"}
          </p>
        )}
      </div>
      <div
        className="audio-stage-track"
        data-loading={bars === undefined || undefined}
      >
        <div
          className="audio-stage-wave"
          style={{ ["--played" as string]: `${progress * 100}%` }}
        >
          {wave ? (
            <>
              <svg
                viewBox={`0 0 ${WAVEFORM_BARS * 2} 64`}
                preserveAspectRatio="none"
                aria-hidden="true"
                className="audio-stage-wave-rest"
              >
                <path d={wave} />
              </svg>
              <svg
                viewBox={`0 0 ${WAVEFORM_BARS * 2} 64`}
                preserveAspectRatio="none"
                aria-hidden="true"
                className="audio-stage-wave-played"
              >
                <path d={wave} />
              </svg>
            </>
          ) : (
            <span className="audio-stage-wave-line" aria-hidden="true" />
          )}
          <i
            className="audio-stage-playhead"
            aria-hidden="true"
            style={{ left: `${progress * 100}%` }}
          />
          <input
            type="range"
            className="audio-stage-seek"
            aria-label="Seek"
            aria-valuetext={`${clock(at)} of ${clock(length)}`}
            min={0}
            max={length || 1}
            step={0.05}
            value={Math.min(at, length || 1)}
            onChange={(e) => seekTo(e.currentTarget.valueAsNumber)}
          />
        </div>
        {intervals && (
          <svg
            className="audio-stage-cues"
            viewBox="0 0 1000 6"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={intervals} />
          </svg>
        )}
      </div>
      <div className="audio-stage-controls">
        <span className="audio-stage-time">
          {clock(at)}
          <span className="audio-stage-total"> / {clock(length)}</span>
        </span>
        <div className="audio-stage-buttons">
          <button
            type="button"
            className="audio-stage-button"
            aria-label={`Back ${SKIP_SECONDS} seconds`}
            onClick={() => seekTo(at - SKIP_SECONDS)}
          >
            <RotateCcw size={16} aria-hidden="true" />
            <span aria-hidden="true">{SKIP_SECONDS}</span>
          </button>
          <button
            type="button"
            className="audio-stage-button is-primary"
            aria-label={playing ? "Pause" : "Play"}
            onClick={toggle}
          >
            {playing ? (
              <Pause size={20} aria-hidden="true" fill="currentColor" />
            ) : (
              <Play size={20} aria-hidden="true" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            className="audio-stage-button"
            aria-label={`Forward ${SKIP_SECONDS} seconds`}
            onClick={() => seekTo(at + SKIP_SECONDS)}
          >
            <span aria-hidden="true">{SKIP_SECONDS}</span>
            <RotateCw size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="audio-stage-extras">
          <button
            type="button"
            className="audio-stage-speed"
            aria-label={`Playback speed ${speed}×. Change speed`}
            onClick={() =>
              setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])
            }
          >
            {speed}×
          </button>
          <button
            type="button"
            className="audio-stage-button"
            aria-label={muted ? "Unmute" : "Mute"}
            onClick={() => {
              if (media.current) media.current.muted = !media.current.muted;
            }}
          >
            {muted ? (
              <VolumeX size={16} aria-hidden="true" />
            ) : (
              <Volume2 size={16} aria-hidden="true" />
            )}
          </button>
          <span className="audio-stage-time is-end">{clock(length)}</span>
        </div>
      </div>
    </div>
  );
}
