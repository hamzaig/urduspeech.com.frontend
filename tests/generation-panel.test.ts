import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GenerationPanel } from "../components/generation-panel";
import { ApiError, explain } from "../lib/api";
import type { JobStatusV1 } from "../lib/contracts";

function panel(
  state: string,
  completedStages: string[],
  freeQueueBusy = false,
  errorCode: string | null = null,
) {
  const job: JobStatusV1 = {
    schemaVersion: "1",
    id: "j1",
    projectId: "p1",
    version: 2,
    etag: "v2",
    supportId: "ref1",
    state,
    completedStages,
    freeQueueBusy,
    retryAfterSeconds: 2,
    errorCode,
    retry: { attempt: 0, nextAttemptAt: null },
    capabilities: {
      canonicalText: completedStages.includes("canonical"),
      correctionComplete: false,
      variantsReady: false,
      timingAvailable: false,
      exportsReady: false,
      txtReady: false,
      timedCaptionsReady: false,
      renderReady: false,
      canCancel: true,
    },
  };
  return renderToStaticMarkup(
    createElement(GenerationPanel, {
      job,
      mediaReady: true,
      busy: false,
      onStart() {},
      cancelAction: null,
    }),
  );
}

test("alignment remains a distinct, unfinished milestone after all five persisted stages", () => {
  const html = panel("aligning", [
    "media",
    "timing",
    "canonical",
    "correction",
    "variants",
  ]);
  assert.match(html, /5 of 6 stages complete/);
  assert.match(html, /aria-current="step"[^>]*>.*?Syncing captions/s);
  assert.equal((html.match(/data-complete="true"/g) ?? []).length, 5);
});

test("a full Free queue explains the wait without starting or advancing a milestone", () => {
  const html = panel("quota_reserved", [], true);
  assert.match(html, /0 of 6 stages complete/);
  assert.match(html, /Both Free workers are busy/);
  assert.match(html, /href="\/studio\/billing"/);
  assert.doesNotMatch(html, /aria-current="step"|>Generate captions</);
});

test("the minute policy appears beside a retry action before starting the job", () => {
  assert.match(
    panel("cancelled", []),
    /retry the same upload in this project/i,
  );
  assert.doesNotMatch(
    panel("aligning", ["canonical"]),
    /retry the same upload in this project/i,
  );
});

test("later Free-queue stages resume and a delivered transcript cannot be billed again", () => {
  assert.match(
    panel("canonical_transcribing", ["media", "timing"], true),
    /resume automatically/i,
  );
  const delivered = panel("cancelled", ["media", "timing", "canonical"]);
  assert.doesNotMatch(delivered, /Try again|start again/i);
  assert.match(delivered, /transcript.*available/i);
  assert.match(
    explain(new ApiError(409, "SOURCE_ALREADY_TRANSCRIBED")),
    /already.*transcribed/i,
  );
});

test("retry preserves completed stages and a stopped job offers a retry", () => {
  const waiting = panel("provider_retrying", ["media", "timing"]);
  assert.match(waiting, /2 of 6 stages complete/);
  assert.doesNotMatch(waiting, /aria-current="step"/);
  const failed = panel("failed", ["media"]);
  assert.match(failed, /Try again/);
  assert.doesNotMatch(failed, /<progress/);
});

test("speech detection failure explains what to listen for and offers a new upload", () => {
  const html = panel("validation_failed", [], false, "NO_SPEECH");
  assert.match(html, /couldn’t detect speech in this recording/i);
  assert.match(html, /voice is clear/i);
  assert.match(html, /not songs or music/i);
  assert.match(html, /No minutes were used/);
  assert.match(html, /href="\/studio\/new"/);
  assert.match(html, /ref1/);
  assert.doesNotMatch(html, /NO_SPEECH|validation.failed|Try again/i);
});

test("a missing audio track is distinct from a quiet voice", () => {
  const html = panel("validation_failed", [], false, "NO_AUDIO");
  assert.match(html, /no audio track/i);
  assert.match(html, /export.*audio/i);
  assert.match(html, /href="\/studio\/new"/);
  assert.doesNotMatch(html, /detect speech/i);
});

test("service failures offer a retry without blaming the recording or showing internal details", () => {
  const html = panel("failed", ["media"], false, "PROVIDER_SCRIPT_MISMATCH");
  assert.match(html, /selected script/i);
  assert.match(html, /Try again/);
  assert.doesNotMatch(html, /provider/i);
  const unknown = panel("failed", [], false, "PRIVATE_DIAGNOSTIC_DETAIL");
  assert.match(unknown, /ref1/);
  assert.doesNotMatch(unknown, /private.diagnostic/i);
});

test("an unconfirmed result points to support and does not invite duplicate work", () => {
  const html = panel("failed", ["media"], false, "PROVIDER_OUTCOME_UNKNOWN");
  assert.match(html, /href="\/contact"/);
  assert.match(html, /ref1/);
  assert.doesNotMatch(html, /Try again/);
});

test("an automatic retry and a deliberate cancellation do not render an old failure", () => {
  const waiting = panel("provider_retrying", [], false, "PROVIDER_UNAVAILABLE");
  assert.match(waiting, /resume automatically/i);
  assert.doesNotMatch(waiting, /Try again|couldn’t finish/i);
  const cancelled = panel("cancelled", [], false, "NO_SPEECH");
  assert.match(cancelled, /generation cancelled/i);
  assert.doesNotMatch(cancelled, /detect speech|no.speech/i);
});

test("an unverified correction or translation keeps the original transcript and gives the real recovery action", () => {
  for (const [code, wording] of [
    ["TEXT_RESPONSE_INVALID", /automatic correction/i],
    ["VARIANT_INVALID", /selected caption format/i],
  ] as const) {
    const html = panel(
      "partial_ready",
      ["media", "timing", "canonical"],
      false,
      code,
    );
    assert.match(html, wording);
    assert.match(html, /original transcript/i);
    assert.match(html, /href="\/contact"/);
    assert.match(html, /ref1/);
    assert.doesNotMatch(
      html,
      /timings need review|Try again|Generate captions/,
    );
  }
  assert.match(
    panel("partial_ready", ["canonical", "variants"]),
    /timings need review/i,
  );
});
