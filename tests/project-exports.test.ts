import test from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectExports } from "../components/project-exports";
import type { Render } from "../lib/contracts";

const render: Render = {
  schemaVersion: "1",
  id: "render1",
  projectId: "p1",
  trackId: "track1",
  sourceVersionId: "v1",
  presetVersionId: "word-pop:1",
  state: "completed",
  progressMs: 0,
  width: 404,
  height: 720,
  watermark: true,
  errorCode: null,
};

function options(overrides: Partial<ComponentProps<typeof ProjectExports>>) {
  return renderToStaticMarkup(
    createElement(ProjectExports, {
      render: null,
      durationMs: 8000,
      canPrepareFiles: true,
      timingReady: true,
      current: false,
      busy: false,
      dirty: false,
      videoBlock: "",
      files: [],
      onEdit() {},
      onRender() {},
      onCancel() {},
      onFiles() {},
      onWatch() {},
      selectedStyle: "Line box",
      renderedStyle: "Word pop",
      download() {},
      ...overrides,
    }),
  );
}

test("the selected render downloads directly even after its source expires", () => {
  const html = options({ render, current: true, videoBlock: "Source expired" });
  assert.match(html, /Download MP4/);
  assert.match(html, /Watch final video/);
  assert.match(html, /Word pop/);
  assert.match(html, /404 × 720/);
  assert.doesNotMatch(html, /Create captioned MP4|Download previous MP4/);
});

test("a changed caption track or appearance keeps the previous video distinct", () => {
  const html = options({ render, current: false });
  assert.match(html, /Create captioned MP4/);
  assert.match(html, /Download previous MP4/);
  assert.match(html, /Word pop/);
  assert.match(html, /Line box/);
  assert.doesNotMatch(html, /Watch final video/);
  assert.doesNotMatch(html, /Ready to download/);
});

test("shows the next MP4's inspected resolution, size cap and bitrate before create or retry", () => {
  const preflight = {
    details: {
      geometry: { width: 720, height: 1280 },
      maxRenderHeight: 720 as const,
      maxRenderBytes: 104857600,
      durationMs: 180000,
      bitrate: { ceilingKbps: 4095, pressure: "size_limited" as const },
    },
    sourceFrame: { width: 640, height: 480 },
  };
  for (const [current, previous] of [
    [false, render],
    [true, { ...render, state: "failed" }],
  ] as const) {
    const html = options({ current, render: previous, preflight });
    assert.match(
      html,
      /720 × 1280[^]*100 MiB[^]*4,095 kbps[^]*(Create captioned MP4|Retry MP4 export)/,
    );
    assert.match(html, /softer|soften/);
    assert.doesNotMatch(html, /640 × 480|404 × 720/);
  }
  const completed = options({ current: true, render, preflight });
  assert.match(completed, /404 × 720/);
  assert.doesNotMatch(completed, /720 × 1280/);
});

test("uses the upright browser frame for a legacy source and keeps small inputs at their own size", () => {
  const html = options({
    preflight: {
      sourceFrame: { width: 321, height: 241 },
      plan: { maxRenderHeight: 2160, maxRenderBytes: 268435456 },
    },
  });
  assert.match(html, /320 × 240 \(estimated\)[^]*256 MiB/);
  assert.doesNotMatch(html, /3840 × 2160|kbps/);
});

test("an unknown plan never supplies a made-up resolution or size cap", () => {
  const html = options({
    preflight: { sourceFrame: { width: 3840, height: 2160 } },
  });
  assert.match(html, /resolution/i);
  assert.match(html, /size limit/i);
  assert.doesNotMatch(html, /\d+ × \d+|\d+ MiB|kbps/);
});

test("the encoder floor is a fit warning and audio-only media has no MP4 estimate", () => {
  const html = options({
    preflight: {
      details: {
        geometry: { width: 2160, height: 3840 },
        maxRenderHeight: 2160,
        maxRenderBytes: 268435456,
        durationMs: 5400000,
        bitrate: { ceilingKbps: 250, pressure: "minimum" },
      },
    },
  });
  assert.match(
    html,
    /2160 × 3840[^]*256 MiB[^]*90:00[^]*250 kbps[^]*may exceed/,
  );
  assert.doesNotMatch(
    options({ preflight: { details: null } }),
    /Expected MP4|kbps/,
  );
});

test("a short inspected clip shows the full bitrate allowance beside its actual small frame", () => {
  const html = options({
    preflight: {
      details: {
        geometry: { width: 96, height: 160 },
        maxRenderHeight: 2160,
        maxRenderBytes: 268435456,
        durationMs: 1000,
        bitrate: { ceilingKbps: 24000, pressure: "normal" },
      },
    },
  });
  assert.match(html, /96 × 160[^]*256 MiB[^]*0:01[^]*24,000 kbps/);
  assert.doesNotMatch(html, /estimated|softer|may exceed/);
});

test("pending video only shows a percentage when the encoder reports progress", () => {
  const pending = { ...render, state: "rendering" } as const;
  const progress = (progressMs: number) =>
    options({ render: { ...pending, progressMs }, current: true }).match(
      /<progress[^>]*>/,
    )?.[0] ?? "";
  assert.match(progress(0), /aria-label="Video export progress"/);
  assert.doesNotMatch(progress(0), /value=/);
  assert.match(progress(2000), /value="25"/);
});

test("transcript-only projects can prepare TXT and keep video export unavailable", () => {
  const html = options({
    timingReady: false,
    videoBlock: "The video needs timed captions.",
  });
  assert.match(html, /SRT and VTT need caption timing/);
  assert.match(html, /disabled=""[^>]*>[^]*?Create captioned MP4/);
  assert.match(
    html,
    /<button class="secondary" type="button">[^]*?Prepare subtitle files/,
  );
});

test("a ready TXT does not hide the action to prepare missing timed formats", () => {
  const html = options({
    files: [
      {
        id: "file1",
        sourceVersionId: "v1",
        trackId: "track1",
        format: "txt",
        variant: "urdu",
        state: "ready",
        errorCode: null,
        downloadPath: "/v1/exports/file1/download",
      },
    ],
  });
  assert.match(html, /Download TXT/);
  assert.match(html, /Prepare subtitle files/);
});
