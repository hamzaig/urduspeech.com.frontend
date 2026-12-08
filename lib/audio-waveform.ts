/** Bars drawn across the audio preview. */
export const WAVEFORM_BARS = 140;
/**
 * Larger downloads are not decoded in the browser: decoding holds the whole
 * recording in memory. Those recordings fall back to the caption timeline.
 */
export const WAVEFORM_MAX_BYTES = 32 * 1024 * 1024;
/** Decode at a low rate: enough for loudness, a fraction of the memory. */
const DECODE_RATE = 8000;

/**
 * Reduce PCM channels to `bars` peak heights between 0 and 1. A square-root
 * curve keeps quiet speech visible next to loud passages.
 */
export function waveformPeaks(
  channels: readonly ArrayLike<number>[],
  bars = WAVEFORM_BARS,
): number[] {
  const length = channels[0]?.length ?? 0;
  if (!length || bars < 1) return [];
  const peaks = new Array<number>(bars).fill(0);
  for (let bar = 0; bar < bars; bar++) {
    const start = Math.floor((bar * length) / bars),
      end = Math.max(start + 1, Math.floor(((bar + 1) * length) / bars));
    let peak = 0;
    for (const data of channels)
      for (let i = start; i < end && i < length; i++) {
        const value = Math.abs(data[i]);
        if (value > peak) peak = value;
      }
    peaks[bar] = peak;
  }
  const loudest = Math.max(...peaks);
  if (!loudest) return peaks;
  return peaks.map((peak) => Math.sqrt(peak / loudest));
}

const cache = new Map<string, Promise<number[] | null>>();

/** Strip the signature so a refreshed presigned URL reuses the same peaks. */
const cacheKey = (src: string) => {
  try {
    const url = new URL(src);
    return url.origin + url.pathname;
  } catch {
    return src;
  }
};

/**
 * Download and decode a recording into waveform peaks. Resolves `null` when
 * the file is too large, the browser cannot decode it, or storage refuses the
 * cross-origin read; the caller then draws only the caption timeline.
 */
export function loadWaveform(src: string): Promise<number[] | null> {
  const key = cacheKey(src);
  const known = cache.get(key);
  if (known) return known;
  const pending = decode(src).catch(() => null);
  cache.set(key, pending);
  void pending.then((peaks) => {
    if (!peaks) cache.delete(key);
  });
  return pending;
}

async function decode(src: string): Promise<number[] | null> {
  if (typeof OfflineAudioContext === "undefined") return null;
  const response = await fetch(src, { credentials: "omit" });
  if (!response.ok) return null;
  const declared = Number(response.headers.get("content-length"));
  if (declared > WAVEFORM_MAX_BYTES) {
    void response.body?.cancel();
    return null;
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > WAVEFORM_MAX_BYTES) return null;
  const context = new OfflineAudioContext(1, 1, DECODE_RATE);
  const audio = await context.decodeAudioData(bytes);
  const channels = Array.from(
    { length: Math.min(2, audio.numberOfChannels) },
    (_, i) => audio.getChannelData(i),
  );
  return waveformPeaks(channels);
}
