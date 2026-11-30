"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Clock3,
  Play,
  Captions,
  Scissors,
  Search,
} from "lucide-react";
import {
  captionTime,
  countOccurrences,
  hasLanguagePair,
  type DraftCue as Cue,
} from "@/lib/caption-edits";

type LineProps = {
  variant: string;
  englishFirst: boolean;
  onJoin: (index: number) => void;
  hasMedia: boolean;
  busy: boolean;
  onSelect: (cue: Cue, play: boolean) => void;
  onChange: (
    index: number,
    field: "text" | "startMs" | "endMs",
    value: string | number,
  ) => void;
};

const CaptionLine = memo(function CaptionLine({
  cue,
  index: i,
  active,
  hasNext,
  variant,
  englishFirst,
  onJoin,
  hasMedia,
  busy,
  onSelect,
  onChange,
}: LineProps & { cue: Cue; index: number; active: boolean; hasNext: boolean }) {
  const lines = cue.text.split("\n");
  const paired =
    variant === "bilingual" &&
    (cue.requiresLanguagePair || hasLanguagePair(cue.text));
  return (
    <li id={`caption-line-${cue.position}`} data-current={active || undefined}>
      <button
        className="line-play"
        type="button"
        aria-label={`${hasMedia ? "Play" : "Preview"} caption ${i + 1}`}
        onClick={() => onSelect(cue, true)}
      >
        {hasMedia ? (
          <Play size={13} aria-hidden="true" />
        ) : (
          <Captions size={14} aria-hidden="true" />
        )}
        <span>{i + 1}</span>
      </button>
      <div className="line-content">
        {paired ? (
          (englishFirst ? ["English", "Urdu"] : ["Urdu", "English"]).map(
            (language, role) => (
              <label className="cue-language" key={language}>
                <span>{language}</span>
                <textarea
                  className="line-text"
                  rows={1}
                  aria-label={`Caption ${i + 1}, ${language}`}
                  lang={language === "Urdu" ? "ur" : "en"}
                  dir={language === "Urdu" ? "rtl" : "ltr"}
                  disabled={busy}
                  value={lines[role] ?? ""}
                  maxLength={2000}
                  onFocus={() => onSelect(cue, false)}
                  onChange={(event) => {
                    const pair = [lines[0] ?? "", lines[1] ?? ""];
                    pair[role] = event.target.value.replace(/[\r\n]+/gu, " ");
                    onChange(i, "text", pair.join("\n"));
                  }}
                />
              </label>
            ),
          )
        ) : (
          <textarea
            className="line-text"
            rows={Math.min(6, cue.text.split("\n").length)}
            dir="auto"
            lang={
              variant === "urdu" || /\p{Script=Arabic}/u.test(cue.text)
                ? "ur"
                : undefined
            }
            aria-label={`Caption ${i + 1}`}
            disabled={busy}
            maxLength={2000}
            value={cue.text}
            onFocus={() => onSelect(cue, false)}
            onChange={(event) => onChange(i, "text", event.target.value)}
          />
        )}
        <div className="line-actions">
          <details className="line-timing">
            <summary
              aria-label={`Edit timing for caption ${i + 1}, ${cue.startMs / 1000} to ${cue.endMs / 1000} seconds`}
            >
              <Clock3 size={12} aria-hidden="true" />
              <span>
                {captionTime(cue.startMs, true)} –{" "}
                {captionTime(cue.endMs, true)}
              </span>
              <ChevronDown size={13} aria-hidden="true" />
            </summary>
            <div className="line-time-fields">
              {(["startMs", "endMs"] as const).map((field) => (
                <label key={field}>
                  {field === "startMs" ? "Start (s)" : "End (s)"}
                  <input
                    type="number"
                    step=".001"
                    min="0"
                    disabled={busy}
                    value={cue[field] / 1000}
                    onChange={(event) =>
                      onChange(
                        i,
                        field,
                        Math.round(Number(event.target.value) * 1000),
                      )
                    }
                  />
                </label>
              ))}
            </div>
          </details>
          {hasNext && (
            <button
              type="button"
              className="text-button cue-join"
              disabled={busy}
              aria-label={`Join caption ${i + 1} with caption ${i + 2}`}
              onClick={() => onJoin(i)}
            >
              Join with next
            </button>
          )}
        </div>
        {cue.fallback && <small className="line-warning">Review timing</small>}
      </div>
    </li>
  );
});

export const ProjectCaptionLines = memo(function ProjectCaptionLines({
  cues,
  activePosition,
  playing,
  ...lineProps
}: LineProps & { cues: Cue[]; activePosition?: number; playing: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const region = list.current;
    if (!playing || !region || region.contains(document.activeElement)) return;
    const row = region.querySelector<HTMLElement>("[data-current]");
    if (!row) return;
    const bounds = region.getBoundingClientRect(),
      line = row.getBoundingClientRect();
    if (line.top < bounds.top) region.scrollTop += line.top - bounds.top;
    else if (line.bottom > bounds.bottom)
      region.scrollTop += line.bottom - bounds.bottom;
  }, [activePosition, playing]);

  return (
    <ol
      className="caption-lines"
      aria-label="Caption lines"
      tabIndex={0}
      ref={list}
    >
      {cues.map((cue, i) => (
        <CaptionLine
          key={cue.position}
          cue={cue}
          index={i}
          hasNext={i + 1 < cues.length}
          active={cue.position === activePosition}
          {...lineProps}
        />
      ))}
    </ol>
  );
});

export function ProjectCaptionTools({
  cues,
  busy,
  hasMedia,
  timeMs,
  durationMs,
  onSeek,
  onSplit,
  onReplace,
}: {
  cues: Cue[];
  busy: boolean;
  hasMedia: boolean;
  timeMs: number;
  durationMs: number;
  onSeek: (ms: number) => void;
  onSplit: () => void;
  onReplace: (find: string, replacement: string) => void;
}) {
  const [find, setFind] = useState(""),
    [replacement, setReplacement] = useState("");
  const count = useMemo(() => countOccurrences(cues, find), [cues, find]);
  return (
    <div className="caption-edit-tools">
      {!hasMedia && (
        <label className="caption-playhead">
          Playhead (s)
          <input
            type="number"
            step=".001"
            min="0"
            max={durationMs / 1000}
            value={timeMs / 1000}
            disabled={busy}
            onChange={(e) =>
              onSeek(
                Math.max(
                  0,
                  Math.min(
                    durationMs,
                    Math.round(Number(e.target.value) * 1000),
                  ),
                ),
              )
            }
          />
        </label>
      )}
      <button
        className="secondary cue-split"
        type="button"
        onClick={onSplit}
        disabled={busy || !cues.length}
      >
        <Scissors size={15} aria-hidden="true" /> Split at playhead
      </button>
      <details className="caption-find">
        <summary>
          <Search size={15} aria-hidden="true" /> Find and replace
        </summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && count && find !== replacement)
              onReplace(find, replacement);
          }}
        >
          <label>
            Find text
            <input
              type="text"
              dir="auto"
              maxLength={2000}
              value={find}
              disabled={busy}
              onChange={(e) => setFind(e.target.value)}
            />
          </label>
          <label>
            Replace with
            <input
              type="text"
              dir="auto"
              maxLength={2000}
              value={replacement}
              disabled={busy}
              onChange={(e) => setReplacement(e.target.value)}
            />
          </label>
          <span role="status">
            {find
              ? `${count} ${count === 1 ? "occurrence" : "occurrences"}`
              : "Case-sensitive, exact text"}
          </span>
          <button
            type="submit"
            className="secondary"
            disabled={busy || !count || find === replacement}
          >
            Replace all
          </button>
        </form>
      </details>
    </div>
  );
}
