import type { AudioTrackStatus, Usage } from "@/lib/contracts";
import { captionTime } from "@/lib/caption-edits";
import { previewOutputFrame, type PreviewFrame } from "@/lib/caption-preview";
import { formatUploadLimit } from "@/lib/plans";

export type Mp4PreflightProps = {
  details?: AudioTrackStatus["renderPreflight"];
  plan?: Pick<Usage["plan"], "maxRenderHeight" | "maxRenderBytes"> | null;
  sourceFrame?: PreviewFrame | null;
  durationMs?: number | null;
  audioOnly?: boolean;
  automatic?: boolean;
};

export function Mp4Preflight({
  details,
  plan,
  sourceFrame,
  durationMs,
  audioOnly,
  automatic,
}: Mp4PreflightProps) {
  if (details === null || (details === undefined && audioOnly))
    return automatic ? (
      <p className="mp4-preflight">
        This is an audio recording. You can download subtitle files when the
        captions are ready.
      </p>
    ) : null;

  const tier = details?.maxRenderHeight ?? plan?.maxRenderHeight;
  // Browser video dimensions are already upright with square pixels. Use them
  // only when the renderer's inspection was unavailable for this source.
  const frame =
    details?.geometry ??
    (tier &&
    sourceFrame &&
    Number.isFinite(sourceFrame.width) &&
    sourceFrame.width >= 2 &&
    Number.isFinite(sourceFrame.height) &&
    sourceFrame.height >= 2
      ? previewOutputFrame(sourceFrame, tier)
      : null);
  const resolution = frame
    ? `${frame.width} × ${frame.height}${details?.geometry ? "" : " (estimated)"}`
    : tier
      ? `Source resolution up to ${tier === 2160 ? "4K" : `${tier}p`}`
      : "Resolution depends on your source and plan";
  const bytes = details?.maxRenderBytes ?? plan?.maxRenderBytes;
  const duration = details?.durationMs ?? durationMs;
  const bitrate = details?.bitrate;
  let quality = "Longer recordings may need more compression to fit.";
  if (bitrate) {
    const rate = `${bitrate.ceilingKbps.toLocaleString("en-US")} kbps`;
    if (bitrate.pressure === "normal")
      quality = `The size limit allows the full video bitrate ceiling of ${rate}.`;
    else if (bitrate.pressure === "minimum")
      quality = `At this length the bitrate ceiling is at its lowest setting of ${rate}. A detailed recording may exceed the size limit.`;
    else
      quality = `At this length, the size limit caps video bitrate at ${rate}. Fast motion and fine detail may look softer.`;
  }
  return (
    <p className="mp4-preflight" role="status" aria-atomic="true">
      <strong>
        {automatic ? "Automatic MP4" : "Expected MP4"} · {resolution}
      </strong>
      <span>
        {bytes
          ? `${formatUploadLimit(bytes)} size limit`
          : "Your plan sets the MP4 size limit"}
        {duration != null &&
          Number.isFinite(duration) &&
          duration > 0 &&
          ` · ${captionTime(duration, duration < 1000)} recording`}
      </span>
      <span>{quality}</span>
    </p>
  );
}
