"use client";

import { useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import {
  CaptionSampleInfo,
  CaptionSampleVideo,
  samplePosters,
  sampleStyles,
  sampleUrl,
  useCaptionSample,
} from "./caption-sample-player";
import {
  captionCues,
  captionModes,
  captionLanguageMeta,
  captionOutputLanguages,
  type CaptionMode,
  sampleCaptionStyles,
} from "@/lib/caption-demo";

export function CaptionStyleGallery({
  preload = false,
}: {
  preload?: boolean;
}) {
  const [styleIndex, setStyleIndex] = useState(0);
  const style = sampleCaptionStyles[styleIndex];
  const [mode, setMode] = useState<CaptionMode>("urdu");
  const player = useCaptionSample();
  const url = sampleUrl(mode, sampleStyles[styleIndex]);

  return (
    <div className="caption-style-gallery app-frame">
      <div className="caption-style-stage" data-visual>
        {!player.active && (
          <>
            <Image
              src={samplePosters[0]}
              alt="A terracotta bowl on a turning wheel in the pottery sample"
              width={samplePosters[0].width}
              height={samplePosters[0].height}
              sizes="(max-width: 760px) calc(100vw - 40px), 720px"
              preload={preload}
              fetchPriority={preload ? "high" : undefined}
              placeholder="blur"
            />
            <div className="caption-style-text public-sample-lines">
              {captionOutputLanguages(mode).map((lang) => (
                <span
                  key={lang}
                  lang={captionLanguageMeta[lang].lang}
                  dir={captionLanguageMeta[lang].dir}
                  data-box={style.box}
                  style={{ color: style.color }}
                >
                  {captionCues[0][lang]}
                </span>
              ))}
            </div>
          </>
        )}
        <CaptionSampleVideo player={player} url={url} mode={mode} />
      </div>
      <div
        className="caption-style-options"
        role="group"
        aria-label="Caption style"
      >
        {sampleCaptionStyles.map((example, index) => (
          <button
            key={example.name}
            type="button"
            aria-pressed={index === styleIndex}
            onClick={() => {
              player.select(sampleUrl(mode, sampleStyles[index]));
              setStyleIndex(index);
            }}
          >
            <span className="caption-style-swatch" aria-hidden="true">
              <span style={{ color: example.color }} data-box={example.box}>
                Aa
              </span>
            </span>
            <span className="caption-style-label">
              <strong>{example.name}</strong>
              <small>{example.description}</small>
            </span>
            {index === styleIndex && <Check size={18} aria-hidden="true" />}
          </button>
        ))}
        <label className="public-sample-language">
          Caption script
          <select
            value={mode}
            onChange={(event) => {
              const next = event.currentTarget.value as CaptionMode;
              player.select(sampleUrl(next, sampleStyles[styleIndex]));
              setMode(next);
            }}
          >
            {captionModes.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <CaptionSampleInfo mode={mode} url={url} failed={player.failed} />
    </div>
  );
}
