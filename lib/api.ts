import { processingFailure } from "./processing-failure";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

export const operatorAccessLost = "urduspeech:operator-access-lost";
export type LostOperatorAccess = "anonymous" | "denied";

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/backend" + path, {
    ...options,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const code = data?.code ?? "REQUEST_FAILED";
    const endpoint = path.split("?")[0];
    if (
      typeof window !== "undefined" &&
      !options.signal?.aborted &&
      endpoint.startsWith("/v1/admin/") &&
      endpoint !== "/v1/admin/session" &&
      code !== "ADMIN_REAUTH_REQUIRED" &&
      code !== "RECENT_AUTH_REQUIRED"
    ) {
      const method = (options.method ?? "GET").toUpperCase();
      if (
        response.status === 401 ||
        (response.status === 403 &&
          (method === "GET" || code === "SYSTEM_ADMIN_REQUIRED"))
      ) {
        window.dispatchEvent(
          new CustomEvent<LostOperatorAccess>(operatorAccessLost, {
            detail: response.status === 401 ? "anonymous" : "denied",
          }),
        );
      }
    }
    throw new ApiError(response.status, code);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}
export function mutation(
  method: string,
  body: unknown,
  key?: string,
): RequestInit {
  return {
    method,
    body: JSON.stringify(body),
    headers: key ? { "Idempotency-Key": key } : {},
  };
}
/** Shown when an action needs a sign-in from the last few minutes. */
export const recentSignInMessage =
  "For your safety, this needs a fresh sign-in. Sign in again, then repeat this within 5 minutes.";
export function explain(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "RECENT_AUTH_REQUIRED") return recentSignInMessage;
    if (error.status === 401)
      return "Sign in to access your projects. If your email is not verified, check your inbox first.";
    if (error.status === 412)
      return "This transcript changed in another session. Reload it before saving your edits.";
    if (error.code === "EMAIL_DOMAIN_NOT_ALLOWED")
      return "Temporary email addresses can't be used. Sign up with your regular email or continue with Google.";
    if (error.code === "IMPERSONATION_RESTRICTED")
      return "Payments, billing and deletions are turned off while you view the app as this user. Exit the user view to continue.";
    if (error.code === "UPLOAD_RATE_LIMIT")
      return "You have several uploads in progress or reached today's upload limit. Finish or cancel an upload, then try again.";
    if (error.code === "SOURCE_ALREADY_TRANSCRIBED")
      return "This recording has already been transcribed. Open its transcript in this project to review or edit the captions.";
    if (error.code === "DECISION_LIMIT")
      return "You have reached today's limit for correction decisions on this account. Try again tomorrow.";
    if (error.code === "CONTACT_BUSY")
      return "We are receiving a lot of messages right now. Please try again in a little while.";
    const failure = processingFailure(error.code);
    if (failure) return `${failure.title}. ${failure.detail}`;
    if (error.status === 429)
      return "Too many requests. Wait a moment, then try again.";
    if (error.status >= 500)
      return "The service is unavailable. Check your project or payment status before trying again.";
    return "We couldn’t complete this request. Check your choices and try again.";
  }
  return "The connection was interrupted. Check your connection and try again.";
}
export function minutes(seconds: number) {
  return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 1 }).format(
    seconds / 60,
  );
}
export function money(minor: number) {
  return "PKR " + new Intl.NumberFormat("en-PK").format(minor / 100);
}
export function downloadPath(path: string) {
  if (!/^\/v1\/(exports|renders)\/[a-f0-9-]+\/download$/.test(path))
    throw Error("Invalid download path");
  return "/api/backend" + path;
}
