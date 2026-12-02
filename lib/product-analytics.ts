import { posthogCaptureOrigin } from "./posthog-config";

/** Pages whose URLs or contents are private; product analytics stays off there. */
const PRIVATE_PATH =
  /^\/(?:admin|studio\/admin|internal-auth|api|deletion-status|reset-password|verify-email)(?:\/|$)/;

/** Only campaign attribution survives in captured URLs; tokens and ids in queries never leave the browser. */
const KEPT_QUERY_KEYS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
]);

export function isPrivateAnalyticsPath(pathname: string) {
  return PRIVATE_PATH.test(pathname);
}

export function sanitizeAnalyticsUrl(value: unknown): unknown {
  if (typeof value !== "string" || !URL.canParse(value)) return value;
  const url = new URL(value);
  const kept = new URLSearchParams();
  for (const [key, val] of url.searchParams) {
    if (KEPT_QUERY_KEYS.has(key)) kept.set(key, val.slice(0, 120));
  }
  url.search = kept.toString();
  url.hash = "";
  return url.href;
}

type CaptureResult = {
  event: string;
  properties?: Record<string, unknown>;
} | null;

/** Drops events from private pages and strips non-attribution query strings and hashes. */
export function sanitizeCapture<T extends CaptureResult>(
  result: T,
  pathname: string,
): T | null {
  if (!result || isPrivateAnalyticsPath(pathname)) return null;
  const props = result.properties;
  if (props) {
    for (const key of [
      "$current_url",
      "$referrer",
      "$initial_current_url",
      "$initial_referrer",
      "$prev_pageview_url",
    ]) {
      if (key in props) props[key] = sanitizeAnalyticsUrl(props[key]);
    }
  }
  return result;
}

function optedOut() {
  const nav = window.navigator as Navigator & {
    globalPrivacyControl?: boolean;
  };
  return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

let started = false;

/**
 * Loads PostHog product analytics when a public project token and an approved
 * PostHog Cloud host are configured. Session recording, autocapture, surveys and
 * remote script loading stay off so transcript text and form values are never sent.
 */
export async function startProductAnalytics() {
  if (started || typeof window === "undefined") return;
  const token = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const apiHost = posthogCaptureOrigin(
    token,
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
  );
  if (!token || !apiHost || optedOut()) return;
  started = true;
  const { default: posthog } = await import("posthog-js");
  posthog.init(token, {
    api_host: apiHost,
    defaults: "2026-08-30",
    capture_pageview: "history_change",
    capture_pageleave: true,
    autocapture: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    person_profiles: "identified_only",
    respect_dnt: true,
    before_send: (result) => sanitizeCapture(result, window.location.pathname),
  });
  (window as Window & { posthog?: typeof posthog }).posthog = posthog;
}
