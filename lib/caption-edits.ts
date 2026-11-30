import type { Track } from "./contracts";

export type DraftCue = Track["content"]["cues"][number] & {
  requiresLanguagePair?: true;
};
type Cue = DraftCue;
type EditableCue = Pick<Cue, "position" | "startMs" | "endMs" | "text">;

export function captionChanges(
  saved: readonly EditableCue[],
  edited: readonly EditableCue[],
): EditableCue[] {
  return edited
    .filter(({ text, startMs, endMs }, index) => {
      const original = saved[index];
      return (
        text !== original.text ||
        startMs !== original.startMs ||
        endMs !== original.endMs
      );
    })
    .map(({ position, text, startMs, endMs }) => ({
      position,
      text,
      startMs,
      endMs,
    }));
}

export function captionReviewHint(
  timingReady: boolean,
  defects: readonly string[],
): string | null {
  if (timingReady) return null;
  const missingWords = [
    "text_coverage",
    "phrase_coverage",
    "phrase_unaligned",
    "unmatched_source",
    "variant_text_mismatch",
  ];
  if (defects.some((reason) => missingWords.includes(reason))) {
    return "Some words are missing timing. Download TXT for the full transcript.";
  }
  if (defects.includes("cue_lines")) {
    return "Some caption lines are too long. Pause at a word break and choose Split at playhead. You can download TXT now.";
  }
  if (defects.includes("cue_reading_rate")) {
    return "Some captions change too quickly to read. Give them more time where the speaker pauses, or shorten the text. You can download TXT now.";
  }
  return "Check the caption start and end times before exporting video. You can download the full transcript as TXT.";
}

/** Seconds on the player, with milliseconds when adjusting a caption boundary. */
export function captionTime(ms: number, precise = false) {
  const value = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(value / 60000);
  const seconds = String(Math.floor(value / 1000) % 60).padStart(2, "0");
  const fraction = String(value % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return `${minutes}:${seconds}${precise && fraction ? "." + fraction : ""}`;
}

export type LiteralReplacement = { find: string; replace: string };
export const MAX_CAPTION_REPLACEMENTS = 16;
export const MAX_CAPTION_PATCH_BYTES = 512 * 1024;
type InsertedCue = Omit<EditableCue, "position"> &
  Pick<Cue, "sourceStart" | "sourceEnd">;
type CaptionSplice = { at: number; remove: number; cues: InsertedCue[] };

export function hasCaptionEdits(saved: Cue[], edited: Cue[]) {
  return (
    saved !== edited &&
    (saved.length !== edited.length ||
      edited.some((cue, i) => {
        const old = saved[i];
        return (
          cue !== old &&
          (cue.text !== old.text ||
            cue.startMs !== old.startMs ||
            cue.endMs !== old.endMs ||
            cue.sourceStart !== old.sourceStart ||
            cue.sourceEnd !== old.sourceEnd)
        );
      }))
  );
}

function replacedText(text: string, replacements: LiteralReplacement[]) {
  for (const { find, replace } of replacements) {
    if (!text.includes(find)) continue;
    const parts = text.split(find);
    if (
      text.length + (parts.length - 1) * (replace.length - find.length) >
      2000
    )
      return null;
    text = parts.join(replace);
  }
  return text;
}

/** Ranges address the immutable parent. Literal replacements apply only to retained cues.
 * A manually edited cue or a new split/join is sent verbatim after those replacements. */
export function captionSavePayload(
  saved: Cue[],
  edited: Cue[],
  replacements: LiteralReplacement[] = [],
) {
  if (!hasCaptionEdits(saved, edited)) return null;
  const samePositions =
    saved.length === edited.length &&
    edited.every(
      (cue, i) =>
        cue.sourceStart === saved[i].sourceStart &&
        cue.sourceEnd === saved[i].sourceEnd,
    );
  const sparse = samePositions
    ? { changes: captionChanges(saved, edited) }
    : null;
  if (sparse && !replacements.length) return sparse;
  const rules = replacements;
  const byStart = new Map(saved.map((cue, i) => [cue.startMs, i]));
  const splices: CaptionSplice[] = [];
  let oldFrom = 0,
    newFrom = 0;
  const flush = (oldEnd: number, newEnd: number) => {
    if (oldFrom === oldEnd && newFrom === newEnd) return;
    const cues = edited
      .slice(newFrom, newEnd)
      .map(({ startMs, endMs, text, sourceStart, sourceEnd }) => ({
        startMs,
        endMs,
        text,
        sourceStart,
        sourceEnd,
      }));
    splices.push({ at: oldFrom, remove: oldEnd - oldFrom, cues });
  };
  for (const [index, cue] of edited.entries()) {
    const original = byStart.get(cue.startMs);
    if (original === undefined || original < oldFrom) continue;
    const old = saved[original];
    if (
      old.endMs !== cue.endMs ||
      old.sourceStart !== cue.sourceStart ||
      old.sourceEnd !== cue.sourceEnd ||
      replacedText(old.text, rules) !== cue.text
    )
      continue;
    flush(original, index);
    oldFrom = original + 1;
    newFrom = index + 1;
  }
  flush(saved.length, edited.length);
  const structural = rules.length
    ? { splices, replacements: rules }
    : { splices };
  if (
    sparse &&
    new Blob([JSON.stringify(sparse)]).size <
      new Blob([JSON.stringify(structural)]).size
  )
    return sparse;
  return structural;
}

export type CaptionEditResult =
  { cues: Cue[]; message: string; focus?: number } | { error: string };

const graphemes = new Intl.Segmenter("ur", { granularity: "grapheme" });
const lengthInGraphemes = (text: string) =>
  Array.from(graphemes.segment(text)).length;
// Customer tracks are validated by packages/captions/src/reading-policy.ts before publishing.
const minDuration = 500,
  maxDuration = 7000,
  lineLimit = 42;

export function hasLanguagePair(text: string) {
  const lines = text.split("\n");
  return lines.length === 2 && lines.every((line) => line.trim());
}

export function editCaptionField(
  cue: Cue,
  field: "text" | "startMs" | "endMs",
  value: string | number,
  variant: string,
): Cue {
  // Keep the two role editors mounted while a user clears one side to retype it.
  const keepPair =
    variant === "bilingual" &&
    (cue.requiresLanguagePair || hasLanguagePair(cue.text));
  return {
    ...cue,
    [field]: value,
    granularity: "customer",
    ...(keepPair && { requiresLanguagePair: true }),
  };
}

export function captionProblem(
  cue: Cue,
  variant: string,
  duration: number,
  previous?: Cue,
): { field: "text" | "timing"; message: string } | undefined {
  const { text, startMs, endMs } = cue;
  const lines = text.split("\n");
  if (!text.trim()) return { field: "text", message: "Enter some text." };
  if (
    variant === "bilingual" &&
    cue.requiresLanguagePair &&
    !hasLanguagePair(text)
  )
    return {
      field: "text",
      message:
        "Keep one line for each language, in the track’s original order.",
    };
  if (
    !Number.isSafeInteger(startMs) ||
    !Number.isSafeInteger(endMs) ||
    startMs < 0 ||
    endMs <= startMs ||
    endMs > duration
  )
    return {
      field: "timing",
      message: "Set its end after its start and within the recording.",
    };
  if (previous && previous.endMs > startMs)
    return {
      field: "timing",
      message: "Its start time overlaps the previous caption.",
    };
  if (endMs - startMs < minDuration || endMs - startMs > maxDuration)
    return {
      field: "timing",
      message: "Each caption must last between 0.5 and 7 seconds.",
    };
  if (
    text.length > 2000 ||
    /[\p{Cc}\p{Cf}]/u.test(text.replaceAll("\n", "")) ||
    /\n\s*\n/u.test(text)
  )
    return {
      field: "text",
      message:
        "Remove empty lines or unsupported characters and keep the text within 2,000 characters.",
    };
  if (
    lines.length > 2 ||
    lines.some((line) => lengthInGraphemes(line) > lineLimit)
  )
    return {
      field: "text",
      message: "Use up to two lines of 42 characters each.",
    };
  if (
    lengthInGraphemes(text.trim().replace(/\s+/gu, " ")) * 1000 >
    30 * (endMs - startMs)
  )
    return {
      field: "timing",
      message:
        "Allow more reading time or shorten the text (30 characters per second).",
    };
}

export function firstDraftProblem(
  track: Pick<
    Track["content"],
    "cues" | "variant" | "mediaDurationMs" | "timingReady"
  >,
  cues: Cue[],
) {
  // An untouched partial row can be longer than today's reading limits. Keep
  // that review work available while the editor repairs a different caption.
  const original = track.timingReady
    ? null
    : new Map(track.cues.map((c) => [c.startMs, c]));
  for (const [index, cue] of cues.entries()) {
    const parent = original?.get(cue.startMs),
      previous = cues[index - 1];
    if (
      parent &&
      parent.endMs === cue.endMs &&
      parent.text === cue.text &&
      parent.sourceStart === cue.sourceStart &&
      parent.sourceEnd === cue.sourceEnd &&
      (!previous ||
        previous.endMs <= cue.startMs ||
        track.cues[parent.position - 1]?.endMs === previous.endMs)
    )
      continue;
    const problem = captionProblem(
      cue,
      track.variant,
      track.mediaDurationMs,
      previous,
    );
    if (problem) return { ...problem, index };
  }
}

function languageLines(text: string, variant: string) {
  if (variant !== "bilingual") return text.trim() ? [text.trim()] : null;
  const lines = text.split("\n").map((line) => line.trim());
  return lines.length === 2 && lines.every(Boolean) ? lines : null;
}

function replaceCueRange(
  cues: Cue[],
  index: number,
  remove: number,
  insert: Cue[],
) {
  return [
    ...cues.slice(0, index),
    ...insert,
    ...cues.slice(index + remove),
  ].map((cue, position) =>
    cue.position === position ? cue : { ...cue, position },
  );
}

function customerCue(cue: Cue): Cue {
  const next = {
    ...cue,
    granularity: "customer",
    confidence: 1,
    fallback: false,
  };
  delete next.displayHoldMs;
  return next;
}

export function splitCaption(
  cues: Cue[],
  playhead: number,
  variant: string,
  duration: number,
): CaptionEditResult {
  const at = Math.round(playhead);
  const index = cues.findIndex((c) => c.startMs < at && at < c.endMs);
  if (index < 0)
    return { error: "Move the playhead inside the caption you want to split." };
  if (cues.length >= 30000)
    return { error: "This track has reached its limit of 30,000 captions." };
  const cue = cues[index];
  if (at - cue.startMs < minDuration || cue.endMs - at < minDuration)
    return {
      error: "Leave at least 0.5 seconds on each side of the playhead.",
    };
  const lines = languageLines(cue.text, variant);
  if (!lines)
    return {
      error:
        variant === "bilingual"
          ? "Enter one line for each language before splitting."
          : "Enter text before splitting this caption.",
    };
  const left: string[] = [],
    right: string[] = [];
  const fraction = (at - cue.startMs) / (cue.endMs - cue.startMs);
  for (const line of lines) {
    const words = [...line.matchAll(/\S+/gu)];
    if (words.length < 2)
      return {
        error:
          variant === "bilingual"
            ? "Each language needs at least two words to split this caption."
            : "This caption needs at least two words to split.",
      };
    const cut =
      words[
        Math.max(
          1,
          Math.min(words.length - 1, Math.round(fraction * words.length)),
        )
      ].index;
    left.push(line.slice(0, cut).trimEnd());
    right.push(line.slice(cut));
  }
  // Both halves originate in the same transcript span. A translation's display offsets are not source offsets.
  const first = customerCue({ ...cue, endMs: at, text: left.join("\n") });
  const second = customerCue({
    ...cue,
    position: index + 1,
    startMs: at,
    text: right.join("\n"),
  });
  const problem =
    captionProblem(first, variant, duration, cues[index - 1]) ??
    captionProblem(second, variant, duration);
  if (problem) return { error: problem.message };
  if (cues[index + 1] && cue.endMs > cues[index + 1].startMs)
    return {
      error: "Adjust the overlap with the next caption before splitting.",
    };
  return {
    cues: replaceCueRange(cues, index, 1, [first, second]),
    focus: index + 1,
    message: `Split caption ${index + 1} at ${captionTime(at, true)}.`,
  };
}

function joinedLine(text: string) {
  if (
    text.split("\n").length <= 2 &&
    text.split("\n").every((line) => lengthInGraphemes(line) <= lineLimit)
  )
    return text;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u)) {
    const next = line ? line + " " + word : word;
    if (line && lengthInGraphemes(next) > lineLimit) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line].join("\n");
}

export function joinCaption(
  cues: Cue[],
  index: number,
  variant: string,
  duration: number,
  source?: string,
): CaptionEditResult {
  const first = cues[index],
    second = cues[index + 1];
  if (!first || !second)
    return { error: "Choose a caption with another caption after it." };
  if (
    first.endMs <= first.startMs ||
    second.endMs <= second.startMs ||
    first.endMs > second.startMs
  )
    return {
      error:
        "Adjust the caption times so the two captions are in order and do not overlap.",
    };
  const gapStart = Math.min(first.sourceEnd, second.sourceEnd);
  const gapEnd = Math.max(first.sourceStart, second.sourceStart);
  if (gapEnd > gapStart) {
    if (source === undefined || gapEnd > source.length)
      return {
        error:
          "Load the source transcript to verify the gap before joining these captions.",
      };
    if (/\S/u.test(source.slice(gapStart, gapEnd)))
      return {
        error:
          "Transcript text between these captions has no timing. Keep them separate and use Export to download the full TXT.",
      };
  }
  const a = languageLines(first.text, variant),
    b = languageLines(second.text, variant);
  if (!a || !b)
    return {
      error:
        variant === "bilingual"
          ? "Both captions need one line for each language before joining."
          : "Enter text in both captions before joining.",
    };
  const lines = a.map((line, i) => line + " " + b[i]);
  const combined = customerCue({
    ...first,
    endMs: second.endMs,
    text: variant === "bilingual" ? lines.join("\n") : joinedLine(lines[0]),
    sourceStart: Math.min(first.sourceStart, second.sourceStart),
    sourceEnd: Math.max(first.sourceEnd, second.sourceEnd),
  });
  const problem = captionProblem(combined, variant, duration, cues[index - 1]);
  if (problem) return { error: problem.message };
  if (cues[index + 2] && combined.endMs > cues[index + 2].startMs)
    return {
      error: "Adjust the overlap with the following caption before joining.",
    };
  return {
    cues: replaceCueRange(cues, index, 2, [combined]),
    focus: index,
    message: `Joined captions ${index + 1} and ${index + 2}.`,
  };
}

function matches(text: string, find: string) {
  let count = 0;
  for (
    let i = text.indexOf(find);
    i !== -1;
    i = text.indexOf(find, i + find.length)
  )
    count++;
  return count;
}

export function countOccurrences(cues: readonly Cue[], find: string) {
  if (!find || /[\r\n]/u.test(find)) return 0;
  return cues.reduce((total, cue) => total + matches(cue.text, find), 0);
}

export function replaceCaptions(
  cues: Cue[],
  find: string,
  replacement: string,
  variant: string,
  duration: number,
  queuedBatches = 0,
): CaptionEditResult {
  if (queuedBatches >= MAX_CAPTION_REPLACEMENTS)
    return {
      error:
        "Save your current edits before running Replace all again. Each version can include 16 replacement batches.",
    };
  if (!find || /[\r\n]/u.test(find + replacement))
    return { error: "Enter a single line of text to find and replace." };
  if (find === replacement)
    return { error: "The replacement is the same as the text to find." };
  const edited = [...cues];
  let count = 0;
  for (const [i, cue] of cues.entries()) {
    const occurrences = matches(cue.text, find);
    if (!occurrences) continue;
    if (
      cue.text.length + occurrences * (replacement.length - find.length) >
      2000
    )
      return {
        error: `Caption ${i + 1} would exceed 2,000 characters. No replacements were made.`,
      };
    const text = cue.text.replaceAll(find, () => replacement);
    const next = editCaptionField(cue, "text", text, variant);
    const problem = captionProblem(next, variant, duration);
    if (problem)
      return {
        error: `Caption ${i + 1}: ${problem.message} No replacements were made.`,
      };
    edited[i] = next;
    count += occurrences;
  }
  if (!count) return { error: "No occurrences found." };
  return {
    cues: edited,
    message: `Replaced ${count} ${count === 1 ? "occurrence" : "occurrences"}.`,
  };
}
