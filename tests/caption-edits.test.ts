import { test } from "node:test";
import assert from "node:assert/strict";
import { bridge, MAX_BODY } from "../lib/bridge";
import {
  captionChanges,
  captionReviewHint,
  captionTime,
} from "../lib/caption-edits";

test("caption review explains the available repair and keeps successful timing repairs quiet", () => {
  assert.equal(captionReviewHint(true, ["readability_hold"]), null);
  assert.match(captionReviewHint(false, ["cue_lines"])!, /split at playhead/i);
  assert.match(captionReviewHint(false, ["cue_reading_rate"])!, /more time/i);
  assert.match(
    captionReviewHint(false, ["cue_lines", "text_coverage"])!,
    /missing timing/i,
  );
  assert.doesNotMatch(
    captionReviewHint(false, ["unknown_internal_state"])!,
    /unknown_internal_state/,
  );
});

for (const [hours, count] of [
  [3, 1919],
  [6, 3839],
]) {
  test(`one edited cue on a ${hours}-hour track fits the bridge request limit`, async () => {
    const text = "\u0627".repeat(40) + "\n" + "\u0628".repeat(40);
    const cues = Array.from({ length: count }, (_, position) => ({
      position,
      startMs: position * 5500,
      endMs: position * 5500 + 4000,
      text,
      sourceStart: 0,
      sourceEnd: 81,
      confidence: 0.95,
      granularity: "word-group",
      fallback: false,
    }));
    const position = Math.floor(count / 2);
    const changed = {
      position,
      startMs: cues[position].startMs + 200,
      endMs: cues[position].endMs,
      text: "Updated caption",
    };
    const edited = cues.map((cue) =>
      cue.position === position ? { ...cue, ...changed } : cue,
    );
    assert.deepEqual(captionChanges(cues, cues), []);
    const changes = captionChanges(cues, edited);
    const legacyBody = JSON.stringify({ cues: edited });
    const compactBody = JSON.stringify({ changes });
    assert.ok(Buffer.byteLength(legacyBody) > MAX_BODY);
    assert.deepEqual(changes, [changed]);

    const env = {
      APP_ORIGIN: "https://app.example.test",
      BACKEND_ORIGIN: "https://api.example.test",
    };
    const segments = ["v1", "caption-tracks", "track-1"];
    const request = (body: string) =>
      new Request(`${env.APP_ORIGIN}/api/backend/${segments.join("/")}`, {
        method: "PATCH",
        headers: {
          origin: env.APP_ORIGIN,
          "content-type": "application/json",
          "if-match": '"caption:track-1:1"',
          "idempotency-key": "edit-one-cue",
        },
        body,
      });
    let calls = 0;
    const send: typeof fetch = async (_url, init) => {
      calls++;
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("if-match"), '"caption:track-1:1"');
      assert.equal(headers.get("idempotency-key"), "edit-one-cue");
      assert.equal(await new Response(init?.body).text(), compactBody);
      return Response.json({ id: "track-2" });
    };
    const before = await bridge(request(legacyBody), segments, env, send);
    assert.equal(before.status, 413);
    assert.equal(calls, 0);
    const after = await bridge(request(compactBody), segments, env, send);
    assert.equal(after.status, 200);
    assert.equal(calls, 1);
  });
}

test("caption boundaries display millisecond precision and long recording times", () => {
  assert.equal(captionTime(1005, true), "0:01.005");
  assert.equal(captionTime(60120, true), "1:00.12");
  assert.equal(captionTime(3600000, true), "60:00");
  assert.equal(captionTime(61001), "1:01");
});

test("a split and a track-wide replacement cross the bridge in a small, ordinary PATCH", async () => {
  const { captionSavePayload } = await import("../lib/caption-edits");
  const base = Array.from({ length: 12000 }, (_, i) => ({
    position: i,
    startMs: i * 1600,
    endMs: (i + 1) * 1600,
    text: "آج موسم",
    sourceStart: i * 10,
    sourceEnd: i * 10 + 7,
    confidence: 1,
    granularity: "phrase",
    fallback: false,
  }));
  const edited = base.map((c) => ({ ...c, text: "کل موسم" }));
  const i = 5000,
    c = edited[i];
  edited.splice(
    i,
    1,
    { ...c, endMs: c.startMs + 800, text: "کل" },
    { ...c, startMs: c.startMs + 800, text: "موسم" },
  );
  const payload = captionSavePayload(
    base,
    edited.map((c, position) => ({ ...c, position })),
    [{ find: "آج", replace: "کل" }],
  );
  assert.ok(Buffer.byteLength(JSON.stringify(base)) > 1024 * 1024);
  const body = JSON.stringify(payload);
  assert.ok(Buffer.byteLength(body) < 512);
  const segments = ["v1", "caption-tracks", "track-1"];
  const response = await bridge(
    new Request(
      "https://app.example.test/api/backend/v1/caption-tracks/track-1",
      {
        method: "PATCH",
        body,
        headers: {
          origin: "https://app.example.test",
          "content-type": "application/json",
          "if-match": '"v1"',
          "idempotency-key": "retry-key",
        },
      },
    ),
    segments,
    {
      APP_ORIGIN: "https://app.example.test",
      BACKEND_ORIGIN: "https://api.example.test",
    },
    async (_url, init) => {
      assert.equal(new Headers(init?.headers).get("if-match"), '"v1"');
      assert.equal(
        new Headers(init?.headers).get("idempotency-key"),
        "retry-key",
      );
      assert.equal(await new Response(init?.body).text(), body);
      return Response.json({ id: "v2" });
    },
  );
  assert.equal(response.status, 200);
});
