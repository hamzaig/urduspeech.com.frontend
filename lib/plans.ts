export interface PlanSpec {
  id: "free" | "starter" | "creator" | "studio";
  name: string;
  pricePkr: number;
  priceDisplay: string;
  billingPeriod: "one-time" | "monthly";
  minutes: number;
  maxDurationMinutes: number;
  maxUploadBytes: number;
  maxUploadLabel: string;
  maxOutputLabel: string;
  retentionDays: number;
  videoQuality: string;
  watermark: boolean;
  recommended: boolean;
  summary: string;
}

const MiB = 1024 ** 2;
const GiB = 1024 ** 3;
// Mirrors MAX_SCANNABLE_SOURCE_BYTES in the backend media-capabilities contract.
const scannerLimit = 2 * GiB - 4096;

export function formatUploadLimit(
  bytes: number,
  locale: "en" | "ur" = "en",
): string {
  if (bytes === scannerLimit)
    return locale === "ur" ? "2 GiB سے ذرا کم" : "just under 2 GiB";
  if (bytes % GiB === 0) return `${bytes / GiB} GiB`;
  if (bytes % MiB === 0) return `${bytes / MiB} MiB`;
  return `${bytes.toLocaleString("en-US")} bytes`;
}

function uploadLimit(maxUploadBytes: number) {
  return { maxUploadBytes, maxUploadLabel: formatUploadLimit(maxUploadBytes) };
}

export const MP4_LIMITS = {
  free: {
    videoQuality: "up to 720p with a watermark",
    maxOutputLabel: "100 MiB",
    watermark: true,
  },
  paid: {
    videoQuality: "original resolution up to 4K without a watermark",
    maxOutputLabel: "256 MiB",
    watermark: false,
  },
} as const;

export const MP4_SIZE_LIMITS = `${MP4_LIMITS.free.maxOutputLabel} on Free and ${MP4_LIMITS.paid.maxOutputLabel} on paid plans`;

export const MINUTE_RESERVATION =
  "We reserve minutes based on the length of your recording. If transcription succeeds, those minutes are used. If transcription fails before the transcript is ready, the reserved minutes return to your balance.";
export const MINUTE_CANCELLATION =
  "Cancel during the initial queue or recording check to keep your minutes. Once your job reaches the Preparing audio stage, cancelling uses the reserved minutes. If you cancel before the transcript is delivered, you can retry the same upload in this project without using those minutes twice.";

export const STUDIO_UPLOAD_ENTITLEMENT = "5 GiB";
export const STUDIO_UPLOAD_NOTE = `Studio includes a ${STUDIO_UPLOAD_ENTITLEMENT} upload entitlement. The scanner currently limits each Creator and Studio upload to ${formatUploadLimit(scannerLimit)}.`;

export const PLAN_BY_ID = {
  free: {
    id: "free",
    name: "Free",
    pricePkr: 0,
    priceDisplay: "0",
    billingPeriod: "one-time",
    minutes: 10,
    maxDurationMinutes: 10,
    ...uploadLimit(100 * MiB),
    retentionDays: 3,
    ...MP4_LIMITS.free,
    recommended: false,
    summary:
      "One-time 10-minute allowance (no card required) to test Urdu transcription, subtitle exports, and captioned MP4 rendering.",
  },
  starter: {
    id: "starter",
    name: "Starter",
    pricePkr: 999,
    priceDisplay: "999",
    billingPeriod: "monthly",
    minutes: 60,
    maxDurationMinutes: 60,
    ...uploadLimit(GiB),
    retentionDays: 15,
    ...MP4_LIMITS.paid,
    recommended: false,
    summary:
      "60 monthly minutes for weekly reels, voice notes, and short interviews with 15-day retention.",
  },
  creator: {
    id: "creator",
    name: "Creator",
    pricePkr: 2499,
    priceDisplay: "2,499",
    billingPeriod: "monthly",
    minutes: 200,
    maxDurationMinutes: 180,
    ...uploadLimit(scannerLimit),
    retentionDays: 30,
    ...MP4_LIMITS.paid,
    recommended: true,
    summary:
      "200 monthly minutes for active YouTube channels, podcasts, and bilingual creators with 3-hour max recordings and 30-day retention.",
  },
  studio: {
    id: "studio",
    name: "Studio",
    pricePkr: 5999,
    priceDisplay: "5,999",
    billingPeriod: "monthly",
    minutes: 500,
    maxDurationMinutes: 360,
    ...uploadLimit(scannerLimit),
    retentionDays: 90,
    ...MP4_LIMITS.paid,
    recommended: false,
    summary:
      "500 monthly minutes for production teams, journalists, and high-volume channels with 6-hour max recordings and 90-day retention.",
  },
} satisfies Record<PlanSpec["id"], PlanSpec>;

export const PLANS: readonly PlanSpec[] = Object.values(PLAN_BY_ID);

export const MANUAL_PAYMENT_METHODS = [
  "Bank transfer",
  "JazzCash",
  "Easypaisa",
  "SadaPay",
  "NayaPay",
] as const;
