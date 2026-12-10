import assert from "node:assert/strict";
import test from "node:test";
import {
  categoryLabel,
  feedbackCategories,
  projectFromPath,
  renderReasonLabels,
} from "../lib/feedback";
import routes from "../lib/routes.json";

test("feedback categories mirror the backend's closed lists", () => {
  for (const [kind, list] of Object.entries(feedbackCategories)) {
    const keys = list.map(([key]) => key);
    assert.equal(new Set(keys).size, keys.length, kind);
    assert.ok(keys.includes("other"), kind);
    for (const key of keys) assert.match(key, /^[a-z][a-z_]{1,39}$/);
  }
  assert.deepEqual(Object.keys(renderReasonLabels), [
    "captions_wrong",
    "timing_off",
    "style_issue",
    "video_quality",
    "slow",
    "missing_parts",
    "other",
  ]);
  assert.equal(categoryLabel("quality", "timing_off"), "Timing is off");
  assert.equal(categoryLabel("problem", "unknown_key"), "unknown key");
});

test("reports link to the project only from an exact project route", () => {
  const id = "22222222-2222-4222-8222-222222222222";
  assert.equal(projectFromPath(`/studio/projects/${id}`), id);
  assert.equal(projectFromPath(`/studio/projects/${id}/export`), id);
  assert.equal(projectFromPath("/studio/projects/not-a-uuid"), undefined);
  assert.equal(projectFromPath(`/admin/projects/${id}`), undefined);
});

test("feedback endpoints are bridged", () => {
  for (const [path, method] of [
    ["/v1/feedback", "POST"],
    ["/v1/admin/feedback", "GET"],
    ["/v1/admin/feedback/{feedbackId}", "PATCH"],
    ["/v1/admin/friction", "GET"],
  ])
    assert.ok(
      routes.some((r) => r.path === path && r.method === method),
      path,
    );
});
