import assert from "node:assert/strict";
import { test } from "node:test";
import { problemExplanation } from "../lib/problem-explanation";
import { UPLOAD_ACCEPT } from "../lib/upload-formats";

test("explains API problem slugs from the backend's type URIs", () => {
  assert.equal(problemExplanation("rate-limited")?.code, "RATE_LIMITED");
  assert.equal(
    problemExplanation("rate-limited")?.explanation.title,
    "Too many requests",
  );
  // Processing failures reuse the studio wording.
  assert.equal(
    problemExplanation("media-is-image")?.explanation.title,
    "This file is an image",
  );
  assert.equal(
    problemExplanation("something-new")?.explanation.recovery,
    "support",
  );
});

test("rejects slugs that are not problem codes", () => {
  for (const slug of ["", "RATE_LIMITED", "a--b", "-a", "../x", "a".repeat(65)])
    assert.equal(problemExplanation(slug), null, slug);
});

test("lets the file picker offer WhatsApp and Matroska uploads", () => {
  for (const ext of [".opus", ".ogg", ".webm", ".mkv", ".aiff", ".m4v"])
    assert.ok(UPLOAD_ACCEPT.split(",").includes(ext), ext);
  assert.ok(!UPLOAD_ACCEPT.includes(".avi"));
});
