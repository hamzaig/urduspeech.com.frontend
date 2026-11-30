"use client";

import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import firstCue from "@/public/demo-media/pottery/cue-1.webp";
import secondCue from "@/public/demo-media/pottery/cue-2.webp";
import thirdCue from "@/public/demo-media/pottery/cue-3.webp";
import {
  captionCues,
  captionLanguageMeta,
  captionModes,
  captionOutputLanguages,
  captionTime,
  type CaptionMode,
} from "@/lib/caption-demo";
import "./caption-sample-player.css";

export const samplePosters = [firstCue, secondCue, thirdCue] as const;
export const sampleStyles = ["clean", "social-highlight", "boxed"] as const;
type SampleStyle = (typeof sampleStyles)[number];

export function sampleUrl(mode: CaptionMode, style: SampleStyle) {
  return `/demo-media/pottery/${style}-${mode}.mp4`;
}

export function useCaptionSample() {
  const media = useRef<HTMLVideoElement>(null);
  const pending = useRef<{
    url: string;
    time: number;
    playing: boolean;
  } | null>(null);
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = media.current;
    if (!active || !video) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      video.loop = !motion.matches;
    };
    update();
    motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, [active]);

  function load(url: string, time: number, playing: boolean) {
    const video = media.current;
    if (!video) return;
    pending.current = {
      url: new URL(url, document.baseURI).href,
      time,
      playing,
    };
    setFailed(false);
    video.preload = "metadata";
    video.src = url;
    video.load();
    // Keep play in the initiating gesture, including on mobile Safari.
    if (playing)
      void video.play().catch(() => {
        // Native controls also allow play if the browser requires another gesture.
      });
  }

  return {
    media,
    active,
    failed,
    start(url: string, time: number) {
      setActive(true);
      load(url, time, true);
      requestAnimationFrame(() =>
        media.current?.focus({ preventScroll: true }),
      );
    },
    select(url: string) {
      const video = media.current;
      if (
        !active ||
        !video ||
        new URL(url, document.baseURI).href === video.src
      )
        return;
      load(
        url,
        pending.current?.time ?? (video.ended ? 0 : video.currentTime),
        pending.current?.playing ?? (!video.paused && !video.ended),
      );
    },
    seek(time: number) {
      const video = media.current;
      if (pending.current) pending.current.time = time;
      else if (active && video && video.readyState >= 1)
        video.currentTime = time;
    },
    loaded() {
      const video = media.current,
        target = pending.current;
      if (!video || !target || video.currentSrc !== target.url) return;
      if (target.time > 0)
        video.currentTime = Math.min(target.time, video.duration);
      pending.current = null;
    },
    playbackError() {
      if (!media.current?.error) return;
      pending.current = null;
      setFailed(true);
      setActive(false);
    },
  };
}

type Player = ReturnType<typeof useCaptionSample>;

export function CaptionSampleVideo({
  player,
  url,
  mode,
  startAt = 0,
  onTime,
}: {
  player: Player;
  url: string;
  mode: CaptionMode;
  startAt?: number;
  onTime?: (time: number) => void;
}) {
  const language = captionModes.find((item) => item.id === mode)!.label;
  return (
    <>
      <video
        ref={player.media}
        className="public-sample-video"
        hidden={!player.active}
        preload="none"
        controls
        playsInline
        tabIndex={0}
        width={1280}
        height={720}
        aria-label={`Pottery animation with ${language} captions`}
        onLoadedMetadata={player.loaded}
        onError={player.playbackError}
        onTimeUpdate={(event) => {
          if (player.active && event.currentTarget.readyState >= 2)
            onTime?.(event.currentTarget.currentTime);
        }}
      >
        {player.active && (
          <track
            kind="captions"
            src="/demo-media/pottery/urdu.vtt"
            srcLang="ur"
            label="Urdu"
          />
        )}
        Open the captioned MP4 or read the sample transcript below.
      </video>
      {!player.active && (
        <button
          type="button"
          className="public-sample-play"
          onClick={() => player.start(url, startAt)}
        >
          <Play size={18} aria-hidden="true" fill="currentColor" /> Play
          captioned sample
        </button>
      )}
    </>
  );
}

export function CaptionSampleInfo({
  mode,
  url,
  failed,
}: {
  mode: CaptionMode;
  url: string;
  failed: boolean;
}) {
  return (
    <div className="public-sample-info">
      <p>12 s · Original pottery animation with a synthetic Urdu voice.</p>
      <details>
        <summary>Sample transcript</summary>
        <ol>
          {captionCues.map((cue) => (
            <li key={cue.start}>
              <span>
                {captionTime(cue.start)}–{captionTime(cue.end)}
              </span>
              {captionOutputLanguages(mode).map((lang) => (
                <span
                  key={lang}
                  lang={captionLanguageMeta[lang].lang}
                  dir={captionLanguageMeta[lang].dir}
                >
                  {cue[lang]}
                </span>
              ))}
            </li>
          ))}
        </ol>
        <a href={url}>Open the captioned MP4</a>
      </details>
      <noscript>
        <a href={url}>Play the captioned MP4</a>
      </noscript>
      {failed && (
        <p role="status">
          The player could not load. <a href={url}>Open the captioned MP4</a>
        </p>
      )}
    </div>
  );
}
