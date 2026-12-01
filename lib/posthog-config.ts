/** Only public project tokens and the two PostHog Cloud log collectors belong in browser builds. */
export function posthogLogsEndpoint(token?: string, host?: string) {
  const origin = host?.replace(/\/$/, "");
  if (!/^phc_[a-zA-Z0-9_-]{12,160}$/.test(token ?? "")) return;
  if (
    origin === "https://us.i.posthog.com" ||
    origin === "https://eu.i.posthog.com"
  ) {
    return origin + "/i/v1/logs";
  }
}
