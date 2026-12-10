import { test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorEvent } from "@sentry/browser";
import {
  scrubEvent,
  scrubPath,
  sentryDsn,
  sentryIngestOrigin,
} from "../lib/sentry";

const id = "3f2c9a1e-8b7d-4c6e-9f0a-1b2c3d4e5f60";

test("accepts only Sentry SaaS DSNs and returns their ingest origin for CSP", () => {
  assert.equal(
    sentryIngestOrigin("https://abc123@o4501.ingest.us.sentry.io/4502"),
    "https://o4501.ingest.us.sentry.io",
  );
  assert.equal(
    sentryIngestOrigin("https://abc@o1.ingest.sentry.io/2"),
    "https://o1.ingest.sentry.io",
  );
  for (const bad of [
    undefined,
    "",
    "not a url",
    "http://abc@o1.ingest.sentry.io/2",
    "https://o1.ingest.sentry.io/2",
    "https://abc@evil.example/2",
    "https://abc@o1.ingest.sentry.io.evil.example/2",
    "https://abc@o1.ingest.sentry.io:8443/2",
  ])
    assert.equal(sentryIngestOrigin(bad), null, String(bad));
});

test("replaces project and upload IDs in paths", () => {
  assert.equal(
    scrubPath(`/studio/projects/${id}/edit`),
    "/studio/projects/:id/edit",
  );
});

test("drops events from private routes", () => {
  for (const path of [
    "/admin",
    "/studio/admin/users",
    "/auth/login",
    "/reset-password",
    "/verify-email",
  ])
    assert.equal(
      scrubEvent({ type: undefined } as ErrorEvent, path),
      null,
      path,
    );
});

test("keeps error type, product codes and engine messages but strips user data", () => {
  const event = {
    type: undefined,
    message: "user typed secret",
    user: { email: "someone@example.com", ip_address: "1.2.3.4" },
    breadcrumbs: [{ message: "clicked" }],
    extra: { caption: "my words" },
    request: {
      url: `https://urduspeech.com/studio/projects/${id}?token=abc`,
      headers: { cookie: "x" },
    },
    exception: {
      values: [
        {
          type: "TypeError",
          value: `Cannot read properties of undefined (reading 'title') in ${id}`,
          stacktrace: {
            frames: [
              {
                abs_path: "https://urduspeech.com/_next/static/chunks/a.js?v=1",
                vars: { caption: "x" },
              },
            ],
          },
        },
        { type: "Error", value: "UPLOAD_PART_FAILED" },
        { type: "Error", value: "Caption 'hello' is too long" },
        { type: "CustomUserError", value: "anything" },
      ],
    },
  } as unknown as ErrorEvent;
  const out = scrubEvent(event, `/studio/projects/${id}`)!;
  assert.equal(out.user, undefined);
  assert.equal(out.breadcrumbs, undefined);
  assert.equal(out.extra, undefined);
  assert.equal(out.message, "[redacted]");
  assert.deepEqual(out.request, {
    url: "https://urduspeech.com/studio/projects/:id",
  });
  assert.deepEqual(out.tags, { route: "/studio/projects/:id" });
  const [engine, code, free, custom] = out.exception!.values!;
  assert.equal(
    engine.value,
    "Cannot read properties of undefined (reading '…') in :id",
  );
  assert.equal(
    engine.stacktrace!.frames![0].abs_path,
    "https://urduspeech.com/_next/static/chunks/a.js",
  );
  assert.equal(engine.stacktrace!.frames![0].vars, undefined);
  assert.equal(code.value, "UPLOAD_PART_FAILED");
  assert.equal(free.value, "[redacted]");
  assert.deepEqual([custom.type, custom.value], ["Error", "[redacted]"]);
});

test("the built-in production DSN is a valid Sentry ingest DSN", () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { node: env.NODE_ENV, dsn: env.NEXT_PUBLIC_SENTRY_DSN };
  try {
    delete env.NEXT_PUBLIC_SENTRY_DSN;
    env.NODE_ENV = "production";
    assert.equal(
      sentryIngestOrigin(sentryDsn()),
      "https://o4512545169932288.ingest.us.sentry.io",
    );
    env.NODE_ENV = "development";
    assert.equal(sentryDsn(), undefined);
  } finally {
    env.NODE_ENV = saved.node;
    if (saved.dsn === undefined) delete env.NEXT_PUBLIC_SENTRY_DSN;
    else env.NEXT_PUBLIC_SENTRY_DSN = saved.dsn;
  }
});
