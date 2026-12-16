import type { JobStatusV1 } from "./contracts";
import { PLAN_BY_ID } from "./plans";

type Recovery = "upload" | "retry" | "billing" | "upgrade" | "support";
export type ProcessingFailure = {
  title: string;
  detail: string;
  recovery: Recovery;
};

export const recoveryLinks = {
  upload: { href: "/studio/new", label: "Upload another recording" },
  billing: { href: "/studio/billing", label: "View plan and minutes" },
  upgrade: {
    href: "/studio/billing",
    label: "See plans for longer recordings",
  },
  support: { href: "/contact", label: "Contact support" },
} as const;

function durationLabel(minutes: number) {
  return minutes % 60 === 0 && minutes > 60
    ? `${minutes / 60} hours`
    : `${minutes} minutes`;
}

/** "Free 10 minutes, Starter 60 minutes, Creator 3 hours, Studio 6 hours". */
const durationLimits = Object.values(PLAN_BY_ID)
  .map((plan) => `${plan.name} ${durationLabel(plan.maxDurationMinutes)}`)
  .join(", ");

export function processingFailure(
  code?: string | null,
): ProcessingFailure | null {
  switch (code) {
    case "NO_SPEECH":
      return {
        title: "We couldn’t detect speech in this recording",
        detail:
          "UrduSpeech transcribes spoken words, not songs or music, so song and music videos can’t be captioned. If this recording has talking, check that the voice is clear and not too quiet or covered by music, then upload it again. No minutes were used.",
        recovery: "upload",
      };
    case "MEDIA_IS_IMAGE":
      return {
        title: "This file is an image",
        detail:
          "Choose a video with speech, or upload the original audio recording.",
        recovery: "upload",
      };
    case "NO_AUDIO":
      return {
        title: "This recording has no audio track",
        detail:
          "Export your video with audio turned on, or upload the original audio file.",
        recovery: "upload",
      };
    case "UNSUPPORTED_MEDIA":
      return {
        title: "We can’t read this recording format",
        detail:
          "Export the video as an MP4 (H.264 video, AAC audio), or upload the audio as MP3, M4A, WAV, or Opus.",
        recovery: "upload",
      };
    case "ENCRYPTED_MEDIA":
      return {
        title: "This recording is protected",
        detail: "Upload an unprotected copy that you have permission to use.",
        recovery: "upload",
      };
    case "INVALID_DURATION":
    case "MEDIA_DURATION_INVALID":
    case "INVALID_MEDIA":
    case "INVALID_STREAM":
      return {
        title: "We couldn’t read this recording",
        detail:
          "Check that the original plays from start to finish. Export a fresh copy with audio and upload it.",
        recovery: "upload",
      };
    case "MALWARE_DETECTED":
      return {
        title: "This file didn’t pass the safety check",
        detail:
          "Scan the original file with your security software and upload a clean copy.",
        recovery: "upload",
      };
    case "SOURCE_DURATION_LIMIT":
      return {
        title: "This recording is longer than your plan allows",
        detail: `Each plan has a longest recording: ${durationLimits}. Upgrade to caption this recording in one go, or trim it or split it into shorter clips and upload a clip.`,
        recovery: "upgrade",
      };
    case "UPLOAD_SIZE_LIMIT":
    case "MEDIA_SCAN_SIZE_LIMIT":
      return {
        title: "This file is too large to process",
        detail:
          "Trim the recording or export a smaller copy and upload it again.",
        recovery: "upload",
      };
    case "MEDIA_EXPIRED":
      return {
        title: "The original recording has expired",
        detail:
          "To process this recording again, upload the original file in a new project.",
        recovery: "upload",
      };
    case "ALLOWANCE_EXHAUSTED":
    case "PLAN_EXPIRED":
      return {
        title: "Your plan has no minutes available for this recording",
        detail:
          "Check your remaining minutes and renewal date in Plan & minutes.",
        recovery: "billing",
      };
    case "CONCURRENCY_LIMIT":
      return {
        title: "Your other recordings are still processing",
        detail: "Wait for one to finish, then try this recording again.",
        recovery: "retry",
      };
    case "TEXT_RESPONSE_INVALID":
      return {
        title: "We couldn’t verify the automatic correction",
        detail:
          "Your original transcript is available. If you need help finishing these captions, share the support reference for this project.",
        recovery: "support",
      };
    case "VARIANT_INVALID":
      return {
        title: "We couldn’t finish the selected caption format",
        detail:
          "Your original transcript is available. If you need help finishing this version, share the support reference for this project.",
        recovery: "support",
      };
    case "PROVIDER_SCRIPT_MISMATCH":
      return {
        title: "We couldn’t write the captions in the selected script",
        detail: "Try generating captions again using the same recording.",
        recovery: "retry",
      };
    case "AUDIO_TRACK_REQUIRED":
    case "INVALID_AUDIO_TRACK":
      return {
        title: "Choose the audio track that contains speech",
        detail:
          "Select a track in the upload check, then start caption generation.",
        recovery: "retry",
      };
    case "PROVIDER_OUTCOME_UNKNOWN":
    case "COMPUTE_OPERATION_UNKNOWN":
      return {
        title: "We couldn’t confirm whether processing finished",
        detail:
          "Share the support reference with us so we can check this attempt before you start another.",
        recovery: "support",
      };
    case "VAD_UNAVAILABLE":
    case "SCANNER_UNAVAILABLE":
    case "MEDIA_PREPARATION_FAILED":
    case "MEDIA_TIMEOUT":
    case "MEDIA_BUSY":
      return {
        title: "We couldn’t finish checking the recording",
        detail: "Please try again in a moment using the same file.",
        recovery: "retry",
      };
    case "PROVIDER_UNAVAILABLE":
    case "PROVIDER_RATE_LIMIT":
    case "TRANSCRIPTION_UNAVAILABLE":
    case "TEXT_PROVIDER_UNAVAILABLE":
      return {
        title: "Caption processing is temporarily unavailable",
        detail: "Wait a moment, then try again from this project.",
        recovery: "retry",
      };
    default:
      return null;
  }
}

export function jobFailure(
  job?: Pick<JobStatusV1, "state" | "errorCode"> | null,
): ProcessingFailure | null {
  if (
    job?.state === "partial_ready" &&
    (job.errorCode === "TEXT_RESPONSE_INVALID" ||
      job.errorCode === "VARIANT_INVALID")
  )
    return processingFailure(job.errorCode);
  if (job?.state !== "validation_failed" && job?.state !== "failed")
    return null;
  return (
    processingFailure(job.errorCode) ?? {
      title: "We couldn’t finish generating captions",
      detail:
        "Try again from this project. If it happens again, share the support reference with us.",
      recovery: "retry",
    }
  );
}
