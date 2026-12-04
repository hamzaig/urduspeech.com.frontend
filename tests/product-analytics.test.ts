import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isPrivateAnalyticsPath,
  sanitizeAnalyticsUrl,
  sanitizeCapture,
} from "../lib/product-analytics";
import {
  posthogAssetsOrigin,
  posthogCaptureOrigin,
  posthogLogsEndpoint,
} from "../lib/posthog-config";

const token = "phc_abcdefghijklmnopqrstuvwxyz";

test("only public tokens and PostHog Cloud origins are accepted", () => {
  assert.equal(
    posthogCaptureOrigin(token, "https://us.i.posthog.com/"),
    "https://us.i.posthog.com",
  );
  assert.equal(
    posthogLogsEndpoint(token, "https://eu.i.posthog.com"),
    "https://eu.i.posthog.com/i/v1/logs",
  );
  assert.equal(posthogCaptureOrigin(token, "https://evil.example"), undefined);
  assert.equal(
    posthogCaptureOrigin(
      "phx_personal_api_key_value",
      "https://us.i.posthog.com",
    ),
    undefined,
  );
  assert.equal(
    posthogCaptureOrigin(undefined, "https://us.i.posthog.com"),
    undefined,
  );
});

test("captured URLs keep campaign attribution and drop tokens and hashes", () => {
  assert.equal(
    sanitizeAnalyticsUrl(
      "https://urduspeech.com/pricing?utm_source=fb&token=secret&email=a%40b.co#plan",
    ),
    "https://urduspeech.com/pricing?utm_source=fb",
  );
  assert.equal(
    sanitizeAnalyticsUrl("https://urduspeech.com/studio/projects/123?tab=x"),
    "https://urduspeech.com/studio/projects/123",
  );
  assert.equal(sanitizeAnalyticsUrl("$direct"), "$direct");
  assert.equal(sanitizeAnalyticsUrl(undefined), undefined);
});

test("private pages send nothing", () => {
  for (const path of [
    "/admin",
    "/admin/payments",
    "/studio/admin",
    "/reset-password",
    "/verify-email",
    "/deletion-status",
    "/internal-auth/callback/google",
  ]) {
    assert.equal(isPrivateAnalyticsPath(path), true, path);
    assert.equal(
      sanitizeCapture({ event: "$pageview", properties: {} }, path),
      null,
    );
  }
  for (const path of [
    "/",
    "/pricing",
    "/studio",
    "/studio/new",
    "/auth/register",
  ]) {
    assert.equal(isPrivateAnalyticsPath(path), false, path);
  }
});

test("event URL properties are sanitized before sending", () => {
  const result = sanitizeCapture(
    {
      event: "$pageview",
      properties: {
        $current_url:
          "https://urduspeech.com/auth/sign-in?next=%2Fstudio&code=abc",
        $referrer: "https://www.google.com/search?q=urdu+captions",
        $prev_pageview_url: "https://urduspeech.com/?utm_campaign=launch",
        page_path: "/auth/sign-in",
      },
    },
    "/auth/sign-in",
  );
  assert.deepEqual(result?.properties, {
    $current_url: "https://urduspeech.com/auth/sign-in",
    $referrer: "https://www.google.com/search",
    $prev_pageview_url: "https://urduspeech.com/?utm_campaign=launch",
    page_path: "/auth/sign-in",
  });
});

test("the configuration host follows the allowed collector and nothing else", () => {
  const token = "phc_" + "a".repeat(24);
  assert.equal(
    posthogAssetsOrigin(token, "https://us.i.posthog.com"),
    "https://us-assets.i.posthog.com",
  );
  assert.equal(
    posthogAssetsOrigin(token, "https://eu.i.posthog.com/"),
    "https://eu-assets.i.posthog.com",
  );
  assert.equal(posthogAssetsOrigin(token, "https://example.com"), undefined);
  assert.equal(
    posthogAssetsOrigin("phx_private", "https://us.i.posthog.com"),
    undefined,
  );
});
