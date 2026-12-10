// Browser crash reporting to Sentry. Enabled only when NEXT_PUBLIC_SENTRY_DSN is set.
// Privacy matches the backend: no user identity, cookies, breadcrumbs, query strings
// or free-form error text leave the browser; private routes and Do Not Track / GPC
// visitors send nothing. The SDK is loaded lazily so the page does not pay for it
// until it has rendered.
import type { ErrorEvent as SentryEvent } from "@sentry/browser";

const privateRoute =
  /^\/(?:admin|studio\/admin|auth|internal-auth|api|deletion-status|reset-password|verify-email)(?:\/|$)/;
const builtInErrors = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "EvalError",
  "URIError",
  "AggregateError",
  "ChunkLoadError",
]);
// Public by design: browser DSNs ship in every page. NEXT_PUBLIC_SENTRY_DSN overrides it;
// development builds report nothing unless that variable is set.
const productionDsn =
  "https://fcdba72b7a0af1f5ca911da29d79a1f9@o4512545169932288.ingest.us.sentry.io/4512545202044928";

/** The DSN this build reports to, if any. */
export function sentryDsn() {
  const configured = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? productionDsn : undefined;
}
const safeCode = /^[A-Z][A-Z0-9_]{2,63}$/;
const uuid = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;

/** The Sentry ingest origin for a DSN, or null when the DSN is not a Sentry SaaS DSN. */
export function sentryIngestOrigin(dsn: string | undefined) {
  if (!dsn || !URL.canParse(dsn)) return null;
  const url = new URL(dsn);
  if (
    url.protocol !== "https:" ||
    !url.username ||
    url.password ||
    url.port ||
    !/^\/\d+$/.test(url.pathname) ||
    !/^o\d+\.ingest\.(?:[a-z]{2}\.)?sentry\.io$/.test(url.hostname)
  )
    return null;
  return url.origin;
}

/** Path with IDs replaced, so project and upload IDs never reach Sentry. */
export function scrubPath(pathname: string) {
  return pathname.replace(uuid, ":id").slice(0, 200);
}

/** Only the error type, a safe product error code and stack frames survive. */
export function scrubEvent(
  event: SentryEvent,
  pathname: string,
): SentryEvent | null {
  if (privateRoute.test(pathname)) return null;
  const path = scrubPath(pathname);
  event.request = { url: "https://urduspeech.com" + path };
  delete event.user;
  delete event.breadcrumbs;
  delete event.extra;
  delete event.contexts?.state;
  event.tags = { route: path };
  if (event.message)
    event.message = safeCode.test(event.message) ? event.message : "[redacted]";
  for (const value of event.exception?.values ?? []) {
    const type =
      value.type && builtInErrors.has(value.type) ? value.type : "Error";
    const message = value.value ?? "";
    value.type = type;
    // Engine messages such as "x is not a function" name code, never user text;
    // other messages may echo user input, so only product error codes are kept.
    value.value = safeCode.test(message)
      ? message
      : type !== "Error"
        ? message
            .replace(uuid, ":id")
            .replace(/(["'`]).*?\1/g, "$1…$1")
            .slice(0, 200)
        : "[redacted]";
    for (const frame of value.stacktrace?.frames ?? []) {
      delete frame.vars;
      if (frame.abs_path) frame.abs_path = frame.abs_path.split(/[?#]/)[0];
    }
  }
  return event;
}

function allowed() {
  const nav = window.navigator as Navigator & {
    globalPrivacyControl?: boolean;
  };
  return nav.doNotTrack !== "1" && !nav.globalPrivacyControl;
}

type Sdk = typeof import("@sentry/browser");
let sdk: Promise<Sdk | null> | undefined;

/** Starts Sentry once per page. Safe to call repeatedly. */
export function startSentry() {
  if (typeof window === "undefined") return;
  const dsn = sentryDsn();
  if (!sentryIngestOrigin(dsn) || !allowed()) return;
  sdk ??= import("@sentry/browser")
    .then((Sentry) => {
      Sentry.init({
        dsn,
        environment: process.env.NEXT_PUBLIC_VERCEL_ENV || "production",
        release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || undefined,
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        defaultIntegrations: false,
        integrations: [
          Sentry.globalHandlersIntegration(),
          Sentry.linkedErrorsIntegration(),
          Sentry.dedupeIntegration(),
        ],
        maxBreadcrumbs: 0,
        beforeBreadcrumb: () => null,
        beforeSend: (event) => scrubEvent(event, window.location.pathname),
      });
      return Sentry;
    })
    .catch(() => null);
}

/** Reports an error caught by a React error boundary. */
export function reportError(error: unknown) {
  startSentry();
  void sdk?.then((Sentry) => Sentry?.captureException(error));
}
