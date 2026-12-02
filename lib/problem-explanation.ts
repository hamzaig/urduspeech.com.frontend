import {
  processingFailure,
  type ProcessingFailure,
} from "./processing-failure";

/** Explains an API problem `type` slug (e.g. "rate-limited") in plain language. */
const general: Record<string, ProcessingFailure> = {
  NOT_FOUND: {
    title: "We couldn’t find that",
    detail:
      "The project, file or link may have been deleted, or it belongs to another account.",
    recovery: "support",
  },
  UNAUTHORIZED: {
    title: "Please sign in again",
    detail: "Your session has ended. Sign in and try the same action again.",
    recovery: "support",
  },
  FORBIDDEN: {
    title: "This account can’t do that",
    detail:
      "Check that you are signed in to the account that owns this project.",
    recovery: "support",
  },
  RATE_LIMITED: {
    title: "Too many requests",
    detail: "Wait a minute, then try again.",
    recovery: "retry",
  },
  SERVICE_UNAVAILABLE: {
    title: "UrduSpeech is briefly unavailable",
    detail: "Please try again in a few minutes.",
    recovery: "retry",
  },
  VALIDATION_FAILED: {
    title: "Some details weren’t accepted",
    detail: "Check the highlighted fields and send the form again.",
    recovery: "retry",
  },
  INTERNAL_ERROR: {
    title: "Something went wrong on our side",
    detail:
      "Try again. If it keeps happening, send us the support reference shown with the error.",
    recovery: "support",
  },
};

export function problemExplanation(slug: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+){0,15}$/.test(slug) || slug.length > 64)
    return null;
  const code = slug.toUpperCase().replaceAll("-", "_");
  return {
    code,
    explanation: processingFailure(code) ??
      general[code] ?? {
        title: "This request couldn’t be completed",
        detail:
          "Try again. If it keeps happening, send us the error code and support reference.",
        recovery: "support" as const,
      },
  };
}
