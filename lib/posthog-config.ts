/** Only public project tokens and the two PostHog Cloud collectors belong in browser builds. */
const POSTHOG_ORIGINS = new Set([
  "https://us.i.posthog.com",
  "https://eu.i.posthog.com",
]);

export function posthogCaptureOrigin(token?: string, host?: string) {
  const origin = host?.trim().replace(/\/$/, "");
  if (!/^phc_[a-zA-Z0-9_-]{12,160}$/.test(token ?? "")) return;
  if (origin && POSTHOG_ORIGINS.has(origin)) return origin;
}

export function posthogLogsEndpoint(token?: string, host?: string) {
  const origin = posthogCaptureOrigin(token, host);
  if (origin) return origin + "/i/v1/logs";
}

/** posthog-js reads its public project configuration (a JSON file) from this host. */
export function posthogAssetsOrigin(token?: string, host?: string) {
  const origin = posthogCaptureOrigin(token, host);
  if (origin) return origin.replace(".i.posthog.com", "-assets.i.posthog.com");
}
