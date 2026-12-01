import { api, ApiError, mutation } from "./api";
import type { CreatedProject, UploadSession } from "./contracts";
import {
  logFrontend,
  type UploadStage,
  type LogContext,
} from "./frontend-logs";
export type UploadProgress = { completed: number; total: number };
export type PartReceipt = {
  partNumber: number;
  size: number;
  etag: string;
  sha256: string;
};
export interface ReceiptStore {
  read(uploadId: string, part: number): PartReceipt | null;
  save(uploadId: string, receipt: PartReceipt): void;
}

class UploadPartFailure extends Error {
  constructor(readonly status?: number) {
    super("UPLOAD_PART_FAILED");
  }
}

export const imageUploadMessage =
  "This file is an image. Choose a video with speech, or upload an audio recording.";

export async function isImageUpload(file: Blob): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...header);
  return (
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      (b, i) => header[i] === b,
    ) ||
    (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) ||
    signature.startsWith("GIF87a") ||
    signature.startsWith("GIF89a") ||
    (signature.startsWith("RIFF") && signature.slice(8, 12) === "WEBP")
  );
}

export function reportUploadStop(
  context: LogContext,
  signal: AbortSignal | undefined,
  error: unknown,
) {
  if (signal?.aborted) {
    logFrontend(
      signal.reason === "user-paused" ? "upload.paused" : "upload.interrupted",
      context,
    );
  } else {
    logFrontend("upload.failed", context, error);
  }
}

export function uploadGuidance(
  error: unknown,
  phase: "create" | "transfer" | "status" = "transfer",
  paused = false,
): string {
  const unconfirmedProject =
    "We could not confirm whether your project was created. Look for it in My projects. If it is missing, try again here with the same file.";
  if (paused) return phase === "create" ? unconfirmedProject : "Upload paused.";
  if (error instanceof UploadPartFailure) {
    if (!error.status)
      return "The browser got no response from file storage. Try again in a moment.";
    if (error.status === 408 || error.status === 429 || error.status >= 500)
      return "File storage is temporarily unavailable. Try again in a moment.";
    return "File storage did not accept part of the upload. Try again from the saved project.";
  }
  if (error instanceof ApiError) {
    if (error.status === 401)
      return "Sign in again, then open My projects to continue.";
    switch (error.code) {
      case "UNSUPPORTED_MEDIA":
        return "This media format is not supported. Check the supported formats.";
      case "UPLOAD_SIZE_LIMIT":
      case "MEDIA_SCAN_SIZE_LIMIT":
        return "This file is larger than the upload limit.";
      case "UPLOAD_RATE_LIMIT":
        return "The upload limit has been reached. Finish an open upload in My projects or try again later.";
      case "PLAN_EXPIRED":
        return "Your plan has expired. Check your plan in Billing.";
      case "INVALID_UPLOAD":
        return "The upload details were not accepted. Check the file and project name.";
      case "UPLOAD_INITIATION_UNKNOWN":
        return unconfirmedProject;
      case "UPLOAD_COMPLETION_UNKNOWN":
        return "We could not confirm whether the upload finished. Reopen the saved project to check its status.";
      case "UPLOAD_PARTS_INCOMPLETE":
      case "UPLOAD_SIZE_MISMATCH":
      case "UPLOAD_OBJECT_MISMATCH":
        return "We could not verify all the uploaded parts. Continue from the saved project with the original file.";
      case "UPLOAD_NOT_FOUND":
      case "UPLOAD_NOT_ACTIVE":
        return "This upload is no longer available here. Reopen the project to check its status.";
    }
    if (error.status === 429)
      return "Too many requests. Wait a moment, then try again.";
    if (error.status === 403)
      return "The upload request was refused. Check which account you are signed in to.";
  } else if (error instanceof Error) {
    switch (error.message) {
      case "MEDIA_IS_IMAGE":
        return imageUploadMessage;
      case "UPLOAD_FILE_SIZE_MISMATCH":
        return "This file has a different size. Choose the same original file.";
      case "UPLOAD_ETAG_MISSING":
        return "We could not confirm that storage received this part of the file.";
      case "UPLOAD_METADATA_INVALID":
      case "UPLOAD_DESTINATION_INVALID":
        return "We could not verify the upload details. Reopen the project to check its status.";
      case "UPLOAD_NOT_RESUMABLE":
        return "This upload is no longer open. Reopen the project to check its status.";
    }
  }
  if (phase === "create") return unconfirmedProject;
  if (phase === "status")
    return "We could not check the upload status. Try again.";
  return "We could not confirm that the upload finished. Check its status in the saved project.";
}

export function uploadReceiptSummary(
  upload: Pick<UploadSession, "state" | "partCount" | "parts">,
): string {
  if (upload.state === "completing")
    return "The final step has started. Continue to check whether it finished.";
  return `At the last check, storage had confirmed ${upload.parts.length} of ${upload.partCount} ${upload.partCount === 1 ? "part" : "parts"}.`;
}
export const browserReceipts: ReceiptStore = {
  read(uploadId, part) {
    try {
      const value = JSON.parse(
        sessionStorage.getItem(`urduspeech-part:${uploadId}:${part}`) ?? "null",
      );
      return value &&
        value.partNumber === part &&
        Number.isSafeInteger(value.size) &&
        typeof value.etag === "string" &&
        /^[a-f0-9]{64}$/.test(value.sha256)
        ? value
        : null;
    } catch {
      return null;
    }
  },
  save(uploadId, receipt) {
    try {
      sessionStorage.setItem(
        `urduspeech-part:${uploadId}:${receipt.partNumber}`,
        JSON.stringify(receipt),
      );
    } catch {
      /* Missing browser storage only requires reuploading that part next time. */
    }
  },
};
// Each retry signs and overwrites just this part number in the same multipart upload.
async function putPartWithRetry(
  uploadId: string,
  number: number,
  blob: Blob,
  send: typeof fetch,
  signal?: AbortSignal,
  onStep?: (stage: UploadStage, part: number) => void,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      onStep?.("sign", number);
      const signed = await api<{ url: string }>(
        `/v1/uploads/${uploadId}/parts/${number}/sign`,
        { ...mutation("POST", {}), signal },
      );
      let url: URL;
      try {
        url = new URL(signed.url);
      } catch {
        throw Error("UPLOAD_DESTINATION_INVALID");
      }
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !/^([a-z0-9.-]+\.)?s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(url.hostname)
      )
        throw Error("UPLOAD_DESTINATION_INVALID");
      let response: Response;
      onStep?.("storage", number);
      try {
        response = await send(url, {
          method: "PUT",
          body: blob,
          credentials: "omit",
          signal,
          referrerPolicy: "no-referrer",
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new UploadPartFailure();
      }
      if (!response.ok) throw new UploadPartFailure(response.status);
      onStep?.("receipt", number);
      const etag = response.headers.get("etag");
      if (!etag) throw Error("UPLOAD_ETAG_MISSING");
      return etag;
    } catch (error) {
      signal?.throwIfAborted();
      const status =
        error instanceof UploadPartFailure || error instanceof ApiError
          ? error.status
          : undefined;
      const transient =
        status === undefined
          ? error instanceof UploadPartFailure || error instanceof TypeError
          : status === 408 || status === 429 || (status >= 500 && status < 600);
      if (!transient || attempt >= 2) throw error;
      await retryDelay(400 * 2 ** attempt, signal);
    }
  }
}

function retryDelay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export async function uploadParts(
  file: Blob,
  upload: CreatedProject["upload"],
  progress: (p: UploadProgress) => void,
  signal?: AbortSignal,
  send: typeof fetch = fetch,
  resume?: { parts: UploadSession["parts"]; receipts: ReceiptStore },
  onStep?: (stage: UploadStage, part: number) => void,
) {
  if (upload.byteSize !== file.size) throw Error("UPLOAD_FILE_SIZE_MISMATCH");
  if (
    !Number.isSafeInteger(upload.partSize) ||
    upload.partSize <= 0 ||
    upload.partSize > 64 * 1024 * 1024 ||
    upload.partCount !== Math.ceil(file.size / upload.partSize)
  )
    throw Error("UPLOAD_METADATA_INVALID");
  if (await isImageUpload(file)) throw Error("MEDIA_IS_IMAGE");
  const parts: { partNumber: number; etag: string }[] = [];
  let completed = 0;
  for (let number = 1; number <= upload.partCount; number++) {
    onStep?.("read_part", number);
    signal?.throwIfAborted();
    const blob = file.slice(
      (number - 1) * upload.partSize,
      number * upload.partSize,
    );
    // Hash one bounded part, never a multi-GiB file in one arrayBuffer. A remote
    // ETag alone cannot establish that a reselected local file is identical.
    const sha256 = resume
      ? Array.from(
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
          ),
          (byte) => byte.toString(16).padStart(2, "0"),
        ).join("")
      : undefined;
    signal?.throwIfAborted();
    const remote = resume?.parts.find((part) => part.partNumber === number),
      receipt = resume?.receipts.read(upload.id, number);
    if (
      remote &&
      receipt &&
      receipt.sha256 === sha256 &&
      receipt.etag === remote.etag &&
      receipt.size === blob.size &&
      remote.size === blob.size
    ) {
      parts.push({ partNumber: number, etag: remote.etag });
      completed += blob.size;
      progress({ completed, total: file.size });
      continue;
    }
    const etag = await putPartWithRetry(
      upload.id,
      number,
      blob,
      send,
      signal,
      onStep,
    );
    parts.push({ partNumber: number, etag });
    if (resume && sha256)
      resume.receipts.save(upload.id, {
        partNumber: number,
        size: blob.size,
        etag,
        sha256,
      });
    completed += blob.size;
    progress({
      completed,
      total: file.size,
    });
  }
  return parts;
}
export async function finishUpload(
  file: Blob,
  upload: CreatedProject["upload"],
  progress: (p: UploadProgress) => void,
  signal?: AbortSignal,
  receipts: ReceiptStore = browserReceipts,
  entry: "new" | "resume" = "new",
) {
  const context: LogContext = {
    entry,
    projectId: upload.projectId,
    uploadId: upload.id,
    stage: "status",
    confirmed: 0,
    total: upload.partCount,
  };
  const pageLeft = () => logFrontend("upload.page_left", context);
  logFrontend("upload.started", context);
  if (typeof window !== "undefined")
    window.addEventListener("pagehide", pageLeft);
  try {
    const current = await api<UploadSession>(`/v1/uploads/${upload.id}`, {
      signal,
    });
    if (current.byteSize !== file.size)
      throw Error("UPLOAD_FILE_SIZE_MISMATCH");
    let result: CreatedProject["upload"] = current;
    if (["checksum_pending", "uploaded"].includes(current.state)) {
      progress({ completed: file.size, total: file.size });
    } else {
      let manifest = current.finalization;
      if (!(manifest && ["uploading", "completing"].includes(current.state))) {
        if (current.state !== "uploading") throw Error("UPLOAD_NOT_RESUMABLE");
        const parts = await uploadParts(
          file,
          current,
          (p) => {
            context.confirmed = Math.ceil(p.completed / current.partSize);
            progress(p);
          },
          signal,
          fetch,
          { parts: current.parts, receipts },
          (stage, part) => {
            context.stage = stage;
            context.part = part;
          },
        );
        manifest = { operationKey: "finalize-" + upload.id, parts };
      }
      context.stage = "finalize";
      delete context.part;
      context.confirmed = manifest.parts.length;
      result = await api<CreatedProject["upload"]>(
        `/v1/uploads/${upload.id}/finalize`,
        {
          ...mutation("POST", { parts: manifest.parts }, manifest.operationKey),
          signal,
        },
      );
    }
    context.confirmed = upload.partCount;
    logFrontend("upload.completed", context);
    return result;
  } catch (error) {
    reportUploadStop(context, signal, error);
    throw error;
  } finally {
    if (typeof window !== "undefined")
      window.removeEventListener("pagehide", pageLeft);
  }
}
