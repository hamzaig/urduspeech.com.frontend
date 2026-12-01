import { posthogLogsEndpoint } from "./posthog-config";

type LogEvent =
  | "upload.started"
  | "upload.completed"
  | "upload.failed"
  | "upload.paused"
  | "upload.interrupted"
  | "upload.page_left"
  | "media_check.failed"
  | "media_check.stalled"
  | "frontend.error"
  | "frontend.unhandled_rejection"
  | "frontend.render_failed";
export type UploadStage =
  | "create"
  | "status"
  | "read_part"
  | "sign"
  | "storage"
  | "receipt"
  | "finalize";
export interface LogContext {
  projectId?: string;
  uploadId?: string;
  entry?: "new" | "resume";
  stage?: UploadStage;
  part?: number;
  confirmed?: number;
  total?: number;
}
const publicCodes = new Set([
  "UPLOAD_PART_FAILED",
  "UPLOAD_ETAG_MISSING",
  "UPLOAD_METADATA_INVALID",
  "UPLOAD_DESTINATION_INVALID",
  "UPLOAD_FILE_SIZE_MISMATCH",
  "UPLOAD_NOT_RESUMABLE",
  "UPLOAD_INITIATION_UNKNOWN",
  "UPLOAD_COMPLETION_UNKNOWN",
  "UPLOAD_PARTS_INCOMPLETE",
  "UPLOAD_SIZE_MISMATCH",
  "UPLOAD_OBJECT_MISMATCH",
  "UPLOAD_NOT_FOUND",
  "UPLOAD_NOT_ACTIVE",
  "UPLOAD_SIZE_LIMIT",
  "UPLOAD_RATE_LIMIT",
  "INVALID_UPLOAD",
  "MEDIA_SCAN_SIZE_LIMIT",
  "SOURCE_NOT_VERIFIED",
  "INVALID_MEDIA",
  "MEDIA_IS_IMAGE",
  "INVALID_STREAM",
  "INVALID_DURATION",
  "SOURCE_DURATION_LIMIT",
  "NO_AUDIO",
  "ENCRYPTED_MEDIA",
  "UNSUPPORTED_MEDIA",
  "MALWARE_DETECTED",
  "PLAN_EXPIRED",
  "REQUEST_FAILED",
]);
const errorTypes = new Set([
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "AbortError",
  "NetworkError",
  "NotAllowedError",
  "QuotaExceededError",
]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
type Scalar = string | number | boolean;
const attribute = ([key, value]: [string, Scalar]) => ({
  key,
  value:
    typeof value === "number"
      ? { intValue: String(value) }
      : typeof value === "boolean"
        ? { boolValue: value }
        : { stringValue: value },
});

function configuredEndpoint() {
  return posthogLogsEndpoint(
    process.env.NEXT_PUBLIC_POSTHOG_KEY,
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
  );
}

function destination() {
  if (typeof window === "undefined") return;
  const { pathname } = window.location;
  const nav = window.navigator as Navigator & {
    globalPrivacyControl?: boolean;
  };
  if (
    nav.doNotTrack === "1" ||
    nav.globalPrivacyControl ||
    /^\/(?:admin|studio\/admin|auth|internal-auth|api|deletion-status|reset-password|verify-email)(?:\/|$)/.test(
      pathname,
    )
  )
    return;
  return configuredEndpoint();
}

function record(event: LogEvent, context: LogContext, error?: unknown) {
  const fields: Record<string, Scalar> = {
    area: /^\/studio(?:\/|$)/.test(window.location.pathname)
      ? "studio"
      : "public",
    online: window.navigator.onLine,
  };
  if (context.projectId && uuid.test(context.projectId))
    fields.project_id = context.projectId;
  if (context.uploadId && uuid.test(context.uploadId))
    fields.upload_id = context.uploadId;
  if (context.entry) fields.entry = context.entry;
  if (context.stage) fields.stage = context.stage;
  if (integer(context.part, 1, 10000)) fields.part_number = context.part;
  if (integer(context.confirmed, 0, 10000))
    fields.confirmed_parts = context.confirmed;
  if (integer(context.total, 1, 10000)) fields.total_parts = context.total;
  if (error instanceof Error) {
    if (publicCodes.has(error.message)) fields.error_code = error.message;
    fields.error_type = errorTypes.has(error.name) ? error.name : "Error";
    if ("status" in error && integer(error.status, 100, 599))
      fields.http_status = error.status;
    if (context.stage === "storage" && error.message === "UPLOAD_PART_FAILED") {
      fields.reason = fields.http_status
        ? "storage_http"
        : "storage_no_response";
    }
  }
  const failed = event.endsWith("failed") || event.startsWith("frontend.");
  const warn =
    event === "media_check.stalled" || event === "upload.interrupted";
  return {
    timeUnixNano: String(Date.now()) + "000000",
    severityText: failed ? "ERROR" : warn ? "WARN" : "INFO",
    severityNumber: failed ? 17 : warn ? 13 : 9,
    body: { stringValue: event },
    attributes: Object.entries(fields).map(attribute),
  };
}

// Retain a bounded set in this tab when a transfer and its diagnostic both lose connectivity.
const pending: ReturnType<typeof record>[] = [];
let sending = false;
export async function flushFrontendLogs() {
  const endpoint = destination();
  if (!endpoint) {
    pending.length = 0;
    return;
  }
  if (sending || !pending.length || window.navigator.onLine === false) return;
  sending = true;
  const batch = pending.splice(0, 20);
  let retry = false;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + process.env.NEXT_PUBLIC_POSTHOG_KEY,
      },
      body: JSON.stringify({
        resourceLogs: [
          {
            resource: {
              attributes: [attribute(["service.name", "urduspeech-frontend"])],
            },
            scopeLogs: [
              { scope: { name: "urduspeech.browser" }, logRecords: batch },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    retry =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
  } catch {
    retry = true;
  } finally {
    sending = false;
  }
  if (retry) {
    pending.unshift(...batch);
    if (pending.length > 40) pending.splice(0, pending.length - 40);
  } else if (pending.length) {
    void flushFrontendLogs();
  }
}

export function logFrontend(
  event: LogEvent,
  context: LogContext = {},
  error?: unknown,
) {
  if (!destination()) return;
  if (pending.length >= 40) pending.shift();
  pending.push(record(event, context, error));
  void flushFrontendLogs();
}

export function listenForFrontendErrors() {
  // The provider stays mounted when a signed-in user navigates from auth to Studio.
  // Each record checks the current route and privacy signals at the time it occurs.
  if (typeof window === "undefined" || !configuredEndpoint()) return;
  const onError = (event: ErrorEvent) =>
    logFrontend("frontend.error", {}, event.error);
  const onRejection = (event: PromiseRejectionEvent) =>
    logFrontend("frontend.unhandled_rejection", {}, event.reason);
  const reconnect = () => {
    void flushFrontendLogs();
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  window.addEventListener("online", reconnect);
  reconnect();
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    window.removeEventListener("online", reconnect);
  };
}
