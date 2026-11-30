"use client";

import Image from "next/image";
import { useState } from "react";
import {
  CaptionSampleInfo,
  CaptionSampleVideo,
  samplePosters,
  sampleUrl,
  useCaptionSample,
} from "./caption-sample-player";
import { nextRadioIndex } from "@/lib/public-a11y";
import {
  captionCues,
  captionLanguageMeta,
  captionModes,
  captionOutputLanguages,
  captionTime,
  type CaptionMode,
} from "@/lib/caption-demo";

const scriptName: Record<CaptionMode, string> = {
  urdu: "اردو",
  romanUrdu: "Roman Urdu",
  english: "English",
  bilingual: "اردو + English",
};

export function StampHero() {
  const [mode, setMode] = useState<CaptionMode>("bilingual");
  const [cueIndex, setCueIndex] = useState(1);
  const [print, setPrint] = useState(0);
  const player = useCaptionSample();
  const [requestedStart, setRequestedStart] = useState(0);
  const url = sampleUrl(mode, "clean");
  const cue = captionCues[cueIndex]!;
  const languages = captionOutputLanguages(mode);

  return (
    <div className="stamp-hero">
      <figure className="stamp-frame">
        {!player.active && (
          <>
            <Image
              src={samplePosters[cueIndex]}
              alt="A terracotta bowl taking shape on a pottery wheel in the sample animation"
              priority
              sizes="(max-width: 60rem) 100vw, 64rem"
              className="stamp-still"
            />
            <span className="stamp-sample">Sample frame</span>
            <span className="stamp-ticket" aria-hidden="true">
              <span
                lang={mode === "romanUrdu" || mode === "english" ? "en" : "ur"}
              >
                {scriptName[mode]}
              </span>
              <span>
                {captionTime(cue.start)}–{captionTime(cue.end)}
              </span>
            </span>
            <figcaption
              key={`${mode}-${cueIndex}-${print}`}
              className="stamp-caption"
              aria-live="polite"
            >
              {languages.map((language, line) => (
                <span
                  key={language}
                  lang={captionLanguageMeta[language].lang}
                  dir={captionLanguageMeta[language].dir}
                  className={`stamp-line stamp-line-${language}`}
                  style={{ animationDelay: `${line * 140}ms` }}
                >
                  {cue[language]}
                </span>
              ))}
            </figcaption>
          </>
        )}
        <CaptionSampleVideo
          player={player}
          url={url}
          mode={mode}
          startAt={requestedStart}
          onTime={(time) => {
            const index = captionCues.findIndex(
              (item) => item.start <= time && time < item.end,
            );
            if (index >= 0) setCueIndex(index);
          }}
        />
      </figure>
      <div className="stamp-controls">
        <div
          className="stamp-blocks"
          role="radiogroup"
          aria-label="Caption script"
        >
          {captionModes.map(({ id, label }, index) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              tabIndex={mode === id ? 0 : -1}
              onKeyDown={(event) => {
                const next = nextRadioIndex(
                  event.key,
                  index,
                  captionModes.length,
                );
                if (next === null) return;
                event.preventDefault();
                const button =
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                    '[role="radio"]',
                  )[next];
                button?.focus();
                button?.click();
              }}
              className="stamp-block"
              onClick={() => {
                player.select(sampleUrl(id, "clean"));
                setMode(id);
                setPrint((count) => count + 1);
              }}
            >
              <span className="stamp-block-face" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="stamp-cues" role="group" aria-label="Sample cue">
          <span className="stamp-cues-label" aria-hidden="true">
            Cue
          </span>
          {captionCues.map((item, index) => (
            <button
              key={item.start}
              type="button"
              aria-pressed={cueIndex === index}
              className="stamp-cue"
              onClick={() => {
                setRequestedStart(item.start);
                player.seek(item.start);
                setCueIndex(index);
                setPrint((count) => count + 1);
              }}
            >
              {captionTime(item.start)}
            </button>
          ))}
        </div>
      </div>
      <CaptionSampleInfo mode={mode} url={url} failed={player.failed} />
    </div>
  );
}
