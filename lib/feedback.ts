import { createContext } from "react";
import { api, mutation } from "@/lib/api";

/** True inside the signed-in studio shell, where the feedback dialog is mounted. */
export const FeedbackAvailable = createContext(false);

/** Mirrors the backend's closed lists (packages/domain/src/feedback/service.ts). */
export type FeedbackKind = "problem" | "quality" | "idea" | "general" | "churn";
export type FeedbackStatus = "new" | "seen" | "resolved";

export const feedbackCategories: Record<
  FeedbackKind,
  readonly (readonly [string, string])[]
> = {
  problem: [
    ["upload_failed", "Upload did not work"],
    ["processing_stuck", "Processing is stuck"],
    ["processing_failed", "Processing failed"],
    ["editor_bug", "Caption editor problem"],
    ["export_failed", "Download or export failed"],
    ["payment_issue", "Payment or plan problem"],
    ["account_issue", "Sign-in or account problem"],
    ["slow", "Too slow"],
    ["other", "Something else"],
  ],
  quality: [
    ["good", "Captions look right"],
    ["words_wrong", "Wrong words"],
    ["timing_off", "Timing is off"],
    ["missing_parts", "Parts are missing"],
    ["english_mixing", "English words handled badly"],
    ["names_wrong", "Names or places wrong"],
    ["style_issue", "Caption style or look"],
    ["other", "Something else"],
  ],
  idea: [
    ["missing_feature", "A feature I need"],
    ["language_support", "Another language or dialect"],
    ["format_support", "Another file format"],
    ["integration", "Connect with another app"],
    ["pricing", "Plans and pricing"],
    ["other", "Something else"],
  ],
  general: [
    ["praise", "Something I like"],
    ["suggestion", "A suggestion"],
    ["question", "A question"],
    ["other", "Something else"],
  ],
  churn: [
    ["too_expensive", "Too expensive"],
    ["poor_accuracy", "Captions were not accurate enough"],
    ["missing_feature", "A feature I needed was missing"],
    ["too_slow", "Too slow"],
    ["hard_to_use", "Hard to use"],
    ["one_time_use", "I only needed it once"],
    ["switching_tool", "Moving to another tool"],
    ["privacy", "Privacy reasons"],
    ["other", "Something else"],
  ],
};

export const feedbackKindLabels: Record<FeedbackKind, string> = {
  problem: "Report a problem",
  quality: "Caption quality",
  idea: "Request a feature",
  general: "Share feedback",
  churn: "Reason for leaving",
};

export const renderReasonLabels = {
  captions_wrong: "Wrong words",
  timing_off: "Timing is off",
  style_issue: "Caption look",
  video_quality: "Video quality",
  slow: "Took too long",
  missing_parts: "Parts missing",
  other: "Something else",
} as const;
export type RenderReason = keyof typeof renderReasonLabels;

export function categoryLabel(kind: FeedbackKind, category: string) {
  return (
    feedbackCategories[kind]?.find(([key]) => key === category)?.[1] ??
    category.replace(/_/g, " ")
  );
}

/** What the reporter was looking at. Only fields the backend accepts; nothing typed by the user. */
export type FeedbackContext = {
  jobId?: string;
  renderId?: string;
  errorCode?: string;
  supportId?: string;
  stage?: string;
};

export function pageContext(extra: FeedbackContext = {}) {
  if (typeof window === "undefined") return { ...extra };
  const context: Record<string, string> = {
    path: window.location.pathname.slice(0, 200),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    userAgent: navigator.userAgent.slice(0, 200),
  };
  const version = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 12);
  if (version) context.appVersion = version;
  for (const [key, value] of Object.entries(extra))
    if (typeof value === "string" && value) context[key] = value;
  return context;
}

export type FeedbackSubmission = {
  kind: FeedbackKind;
  category: string;
  rating?: number;
  message?: string;
  projectId?: string;
  context?: FeedbackContext;
};

export function sendFeedback({
  context,
  message,
  ...rest
}: FeedbackSubmission) {
  const text = message?.trim();
  return api<{ id: string }>(
    "/v1/feedback",
    mutation("POST", {
      ...rest,
      ...(text ? { message: text } : {}),
      context: pageContext(context),
    }),
  );
}

export type FeedbackRequest = {
  kind: FeedbackKind;
  category?: string;
  projectId?: string;
  context?: FeedbackContext;
};

const OPEN_EVENT = "urduspeech:feedback";

/** Opens the studio's feedback dialog from anywhere inside the studio shell. */
export function openFeedback(request: FeedbackRequest) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: request }));
}
export function onFeedbackRequest(
  listener: (request: FeedbackRequest) => void,
) {
  const handler = (event: Event) =>
    listener((event as CustomEvent<FeedbackRequest>).detail);
  window.addEventListener(OPEN_EVENT, handler);
  return () => window.removeEventListener(OPEN_EVENT, handler);
}

/** Pulls the project ID out of /studio/projects/<uuid>, so reports link to it. */
export function projectFromPath(path: string) {
  const match = path.match(
    /^\/studio\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i,
  );
  return match?.[1];
}

export type AdminFeedbackItem = {
  id: string;
  kind: FeedbackKind;
  category: string;
  rating: number | null;
  message: string | null;
  projectId: string | null;
  projectTitle: string | null;
  userId: string;
  userEmail: string;
  context: Record<string, string>;
  status: FeedbackStatus;
  operatorNote: string | null;
  createdAt: string;
  updatedAt: string;
};
export type AdminFeedbackPage = {
  items: AdminFeedbackItem[];
  nextCursor: string | null;
};
export type FrictionSummary = {
  since: string;
  feedback: { kind: FeedbackKind; category: string; count: number }[];
  openFeedback: number;
  captionQuality: { ratings: number; average: number | null; negative: number };
  renderRatings: { ratings: number; average: number | null; low: number };
  friction: { code: string; count: number; users: number }[];
  failures: { kind: "job" | "render"; code: string; count: number }[];
  stalls: {
    signedUpNoProject: number;
    transcribedNoOutput: number;
    checkoutNotPaid: number;
  };
  attention: {
    userId: string;
    email: string;
    signals: string[];
    score: number;
    lastSeenAt: string;
  }[];
};
