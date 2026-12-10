"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { UPLOAD_ACCEPT } from "@/lib/upload-formats";
import { logFrontend } from "@/lib/frontend-logs";
import {
  finishUpload,
  uploadGuidance,
  uploadReceiptSummary,
} from "@/lib/upload";
import type { UploadSession } from "@/lib/contracts";
import { ErrorNotice, Saved } from "./common";
export function ResumeUpload({
  uploadId,
  onComplete,
}: {
  uploadId: string;
  onComplete: () => Promise<void>;
}) {
  const [upload, setUpload] = useState<UploadSession | null>(null),
    [file, setFile] = useState<File | null>(null),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [busy, setBusy] = useState(false),
    [percent, setPercent] = useState(0),
    [done, setDone] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    let live = true;
    setError("");
    api<UploadSession>("/v1/uploads/" + uploadId)
      .then((value) => {
        if (live) setUpload(value);
      })
      .catch((e) => {
        if (live) {
          logFrontend(
            "upload.failed",
            { entry: "resume", stage: "status", uploadId },
            e,
          );
          setError(uploadGuidance(e, "status"));
        }
      });
    return () => {
      live = false;
      controller.current?.abort();
    };
  }, [uploadId, attempt]);
  async function resume() {
    if (!upload || !file) return;
    const owned = new AbortController();
    controller.current = owned;
    setBusy(true);
    setPercent(0);
    setError("");
    try {
      await finishUpload(
        file,
        upload,
        (p) => setPercent(Math.floor((p.completed / p.total) * 100)),
        owned.signal,
        undefined,
        "resume",
      );
      setDone(true);
      await onComplete();
    } catch (e) {
      setError(uploadGuidance(e, "transfer", owned.signal.aborted));
    } finally {
      setBusy(false);
    }
  }
  if (done)
    return (
      <Saved>
        Upload completed. Media validation will continue automatically.
      </Saved>
    );
  if (!upload)
    return error ? (
      <ErrorNotice
        message={error}
        uploadReference={uploadId}
        report={{ category: "upload_failed", stage: "upload" }}
        retry={() => setAttempt((n) => n + 1)}
      />
    ) : (
      <p role="status">Checking your upload…</p>
    );
  if (!["uploading", "completing"].includes(upload.state)) return null;
  return (
    <section className="media-readiness">
      <h2>Finish your upload</h2>
      <p>{uploadReceiptSummary(upload)}</p>
      <p>
        Choose the same original file (
        {(upload.byteSize / 1024 ** 2).toFixed(1)} MiB), then select “Continue
        upload”. This tab reuses parts it can verify and sends the rest.
      </p>
      {error && (
        <ErrorNotice
          message={error}
          uploadReference={uploadId}
          report={{ category: "upload_failed", stage: "upload" }}
        />
      )}
      <label className="field">
        Original audio or video
        <input
          type="file"
          accept={UPLOAD_ACCEPT}
          disabled={busy}
          aria-invalid={
            file && file.size !== upload.byteSize ? true : undefined
          }
          aria-describedby={
            file && file.size !== upload.byteSize
              ? "upload-file-mismatch"
              : undefined
          }
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError("");
          }}
        />
      </label>
      <div className="actions">
        <button
          disabled={busy || !file || file.size !== upload.byteSize}
          onClick={resume}
        >
          {busy ? `Uploading ${percent}%…` : "Continue upload"}
        </button>
        {busy && (
          <button
            className="secondary"
            onClick={() => controller.current?.abort("user-paused")}
          >
            Pause upload
          </button>
        )}
      </div>
      {file && file.size !== upload.byteSize && (
        <p id="upload-file-mismatch" role="alert">
          This file has a different size. Choose the same original file.
        </p>
      )}
    </section>
  );
}
