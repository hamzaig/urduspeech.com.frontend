import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { finishUpload } from "../lib/upload";
import { logFrontend, listenForFrontendErrors } from "../lib/frontend-logs";
import { posthogLogsEndpoint } from "../lib/posthog-config";

const session = {
  id: "00000000-0000-4000-8000-000000000001",
  projectId: "00000000-0000-4000-8000-000000000002",
  mediaId: "00000000-0000-4000-8000-000000000003",
  state: "uploading",
  byteSize: 8,
  partSize: 4,
  partCount: 2,
  parts: [],
  finalization: null,
};
const endpoint = "https://eu.i.posthog.com/i/v1/logs";
const token = "phc_abcdefghijklmnopqrstuvwxyz";
const privateText = "customer@example.org";
const signed = "https://bucket.s3.us-east-2.amazonaws.com/private?sig=private";
const file = new File(["12345678"], privateText);

function browser(t: TestContext) {
  const win = Object.assign(new EventTarget(), {
    location: new URL("https://urduspeech.com/studio/new?secret=private"),
    navigator: { onLine: true, doNotTrack: "0" },
  });
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: win,
  });
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY,
    host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  process.env.NEXT_PUBLIC_POSTHOG_KEY = token;
  process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://eu.i.posthog.com";
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
    if (key === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    else process.env.NEXT_PUBLIC_POSTHOG_KEY = key;
    if (host === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_HOST;
    else process.env.NEXT_PUBLIC_POSTHOG_HOST = host;
  });
  return win;
}

type Value = { stringValue?: string; boolValue?: boolean; intValue?: string };
type Attribute = { key: string; value: Value };
type Record = {
  body: { stringValue: string };
  attributes: Attribute[];
  timeUnixNano: string;
};
function collect(t: TestContext, app: typeof fetch) {
  const records: Record[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, options?: RequestInit) => {
      if (String(url) !== endpoint) return app(url, options);
      assert.equal(
        new Headers(options?.headers).get("authorization"),
        "Bearer " + token,
      );
      assert.equal(options?.credentials, "omit");
      assert.equal(options?.referrerPolicy, "no-referrer");
      const body = String(options?.body);
      for (const secret of [
        privateText,
        "sig=private",
        "secret=private",
        token,
        "raw provider text",
        session.mediaId,
      ]) {
        assert.ok(
          !body.includes(secret),
          "unexpected private content in the log",
        );
      }
      const resource = JSON.parse(body).resourceLogs[0];
      assert.ok(
        resource.resource.attributes.some(
          (a: Attribute) =>
            a.key === "service.name" &&
            a.value.stringValue === "urduspeech-frontend",
        ),
      );
      records.push(...resource.scopeLogs[0].logRecords);
      return Response.json({});
    },
  );
  return records;
}
function attrs(record: Record) {
  return Object.fromEntries(
    record.attributes.map(({ key, value }) => [
      key,
      value.stringValue ?? value.boolValue ?? Number(value.intValue),
    ]),
  );
}

test("a failed second storage part records its stage, status and last confirmed part without customer content", async (t) => {
  browser(t);
  let puts = 0;
  const logs = collect(t, async (url) => {
    if (String(url) === signed)
      return ++puts === 1
        ? new Response(null, { headers: { etag: "secret-etag" } })
        : new Response(null, { status: 503 });
    return Response.json(
      String(url).endsWith("/sign") ? { url: signed } : session,
    );
  });
  await assert.rejects(
    finishUpload(file, session, () => {}),
    /UPLOAD_PART_FAILED/,
  );
  await tick();
  assert.deepEqual(
    logs.map((r) => r.body.stringValue),
    ["upload.started", "upload.failed"],
  );
  const failure = attrs(logs[1]);
  assert.equal(failure.stage, "storage");
  assert.equal(failure.reason, "storage_http");
  assert.equal(failure.http_status, 503);
  assert.equal(failure.part_number, 2);
  assert.equal(failure.confirmed_parts, 1);
  assert.equal(failure.total_parts, 2);
  assert.equal(failure.upload_id, session.id);
  assert.equal(failure.project_id, session.projectId);
  assert.equal(failure.online, true);
});

test("a failure to sign a part never exposes the upstream message or reports a storage rejection", async (t) => {
  browser(t);
  const logs = collect(t, async (url) =>
    String(url).endsWith("/sign")
      ? Response.json({ code: "raw provider text" }, { status: 403 })
      : Response.json(session),
  );
  await assert.rejects(finishUpload(file, session, () => {}));
  await tick();
  const failure = attrs(
    logs.find((r) => r.body.stringValue === "upload.failed")!,
  );
  assert.equal(failure.stage, "sign");
  assert.equal(failure.http_status, 403);
  assert.equal(failure.confirmed_parts, 0);
});

test("resuming a submitted manifest attributes a failure to finalization", async (t) => {
  browser(t);
  const parts = [
    { partNumber: 1, etag: "private-etag" },
    { partNumber: 2, etag: "private-etag" },
  ];
  const logs = collect(t, async (url) =>
    String(url).endsWith("/finalize")
      ? Response.json({ code: "UPLOAD_COMPLETION_UNKNOWN" }, { status: 502 })
      : Response.json({
          ...session,
          state: "completing",
          finalization: { operationKey: "do-not-log-this", parts },
        }),
  );
  await assert.rejects(
    finishUpload(file, session, () => {}, undefined, undefined, "resume"),
  );
  await tick();
  const failure = attrs(
    logs.find((r) => r.body.stringValue === "upload.failed")!,
  );
  assert.equal(failure.stage, "finalize");
  assert.equal(failure.entry, "resume");
  assert.equal(failure.confirmed_parts, 2);
  assert.equal(failure.error_code, "UPLOAD_COMPLETION_UNKNOWN");
});

test("a browser privacy signal keeps even failed uploads out of PostHog", async (t) => {
  const win = browser(t);
  win.navigator.doNotTrack = "1";
  const logs = collect(t, async () =>
    Response.json({ code: "REQUEST_FAILED" }, { status: 503 }),
  );
  await assert.rejects(finishUpload(file, session, () => {}));
  await tick();
  assert.equal(logs.length, 0);
});

test("offline errors keep their observed stage and time when the tab reconnects", async (t) => {
  const win = browser(t);
  const logs = collect(t, async (url) => {
    if (String(url) === signed) {
      win.navigator.onLine = false;
      throw new TypeError(privateText);
    }
    return Response.json(
      String(url).endsWith("/sign") ? { url: signed } : session,
    );
  });
  const stop = listenForFrontendErrors();
  try {
    await assert.rejects(finishUpload(file, session, () => {}));
    await tick();
    assert.deepEqual(
      logs.map((r) => r.body.stringValue),
      ["upload.started"],
    );
    win.navigator.onLine = true;
    win.dispatchEvent(new Event("online"));
    await tick();
    const failure = logs.find((r) => r.body.stringValue === "upload.failed");
    assert.ok(failure);
    assert.equal(attrs(failure).online, false);
    assert.equal(attrs(failure).reason, "storage_no_response");
    assert.equal(attrs(failure).part_number, 1);
    assert.ok(!("http_status" in attrs(failure)));
  } finally {
    stop?.();
  }
});

test("reports a page leaving in-flight and an explicit pause as separate observations", async (t) => {
  const win = browser(t),
    ctrl = new AbortController();
  const logs = collect(t, async (url) => {
    if (String(url) === signed) {
      win.dispatchEvent(new Event("pagehide"));
      ctrl.abort("user-paused");
      ctrl.signal.throwIfAborted();
    }
    return Response.json(
      String(url).endsWith("/sign") ? { url: signed } : session,
    );
  });
  await assert.rejects(finishUpload(file, session, () => {}, ctrl.signal));
  win.dispatchEvent(new Event("pagehide"));
  await tick();
  assert.deepEqual(
    logs.map((r) => r.body.stringValue),
    ["upload.started", "upload.page_left", "upload.paused"],
  );
  assert.equal(attrs(logs[1]).stage, "storage");
});

test("no diagnostic credentials are sent to arbitrary hosts and private pages stay excluded on navigation", async (t) => {
  assert.equal(
    posthogLogsEndpoint("phx_private_abcd", "https://eu.i.posthog.com"),
    undefined,
  );
  assert.equal(
    posthogLogsEndpoint(token, "https://eu.i.posthog.com.example.com"),
    undefined,
  );
  const win = browser(t);
  const logs = collect(t, async () => Response.json({}));
  const stop = listenForFrontendErrors();
  try {
    win.location.pathname = "/admin/users/private";
    logFrontend("frontend.render_failed", {}, new Error(privateText));
    win.location.pathname = "/auth/sign-in";
    win.dispatchEvent(new Event("unhandledrejection"));
    win.location.pathname = "/studio";
    win.dispatchEvent(new Event("error"));
    await tick();
    assert.deepEqual(
      logs.map((r) => r.body.stringValue),
      ["frontend.error"],
    );
    stop?.();
    win.dispatchEvent(new Event("error"));
    await tick();
    assert.equal(logs.length, 1);
  } finally {
    stop?.();
  }
});

test("a session landing on sign-in starts reporting as soon as it navigates into Studio", async (t) => {
  const win = browser(t);
  win.location.pathname = "/auth/sign-in";
  const logs = collect(t, async () => Response.json({}));
  const stop = listenForFrontendErrors();
  try {
    win.dispatchEvent(new Event("error"));
    win.location.pathname = "/studio";
    win.dispatchEvent(new Event("error"));
    await tick();
    assert.deepEqual(
      logs.map((row) => row.body.stringValue),
      ["frontend.error"],
    );
  } finally {
    stop?.();
  }
});
