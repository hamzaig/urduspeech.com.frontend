import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../lib/api";
import { latestAvailableRender } from "../lib/project-render-history";

test("the editor uses the first retained render after an expired MP4", async (t) => {
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    paths.push(path);
    return path.endsWith("/expired")
      ? Response.json({ code: "MEDIA_EXPIRED" }, { status: 410 })
      : Response.json({ id: "kept", state: "completed" });
  });
  const history = [{ id: "expired" }, { id: "kept" }, { id: "older" }];
  const result = await latestAvailableRender(history);
  assert.equal(result.render?.id, "kept");
  assert.deepEqual(paths, [
    "/api/backend/v1/renders/expired",
    "/api/backend/v1/renders/kept",
  ]);
});

test("the editor distinguishes expired MP4 history from a first export", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ code: "MEDIA_EXPIRED" }, { status: 410 }),
  );
  assert.deepEqual(await latestAvailableRender([]), {
    render: null,
    expired: false,
  });
  assert.deepEqual(await latestAvailableRender([{ id: "expired" }]), {
    render: null,
    expired: true,
  });
});

test("render history preserves access errors and transient server failures", async (t) => {
  for (const [status, code] of [
    [401, "UNAUTHORIZED"],
    [404, "PROJECT_NOT_FOUND"],
    [410, "OTHER"],
    [503, "STORAGE_UNAVAILABLE"],
  ] as const) {
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ code }, { status }),
    );
    await assert.rejects(
      latestAvailableRender([{ id: "newest" }, { id: "older" }]),
      (e) => e instanceof ApiError && e.code === code,
    );
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});
