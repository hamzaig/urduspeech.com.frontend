"use client";
import Link from "next/link";
import { AlertCircle, Upload, Check } from "lucide-react";
import { useContext } from "react";
import {
  FeedbackAvailable,
  openFeedback,
  type FeedbackContext,
} from "@/lib/feedback";
export function ErrorNotice({
  message,
  retry,
  signIn = false,
  uploadReference,
  report,
}: {
  message: string;
  retry?: () => void;
  signIn?: boolean;
  uploadReference?: string;
  /** What to attach when the customer reports this error from the studio. */
  report?: FeedbackContext & { category?: string };
}) {
  const canReport = useContext(FeedbackAvailable);
  return (
    <div className="error-notice" role="alert">
      <AlertCircle size={19} />
      <div>
        <p>{message}</p>
        {uploadReference && (
          <small>
            Upload reference <code>{uploadReference}</code>
          </small>
        )}
        {signIn && <Link href="/auth/sign-in">Sign in</Link>}
        {retry && (
          <button className="text-button" onClick={retry}>
            Try again
          </button>
        )}
        {canReport && (
          <button
            type="button"
            className="text-button report-problem"
            onClick={() => {
              const { category, ...context } = report ?? {};
              openFeedback({
                kind: "problem",
                category,
                context: {
                  ...(uploadReference ? { supportId: uploadReference } : {}),
                  ...context,
                },
              });
            }}
          >
            Report this problem
          </button>
        )}
      </div>
    </div>
  );
}
export function PageTitle({
  title,
  description,
  action,
}: {
  title: React.ReactNode;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function UploadLink() {
  return (
    <Link className="button" href="/studio/new">
      <Upload size={18} />
      Upload audio or video
    </Link>
  );
}
export function Saved({ children }: { children: React.ReactNode }) {
  return (
    <p className="success" role="status">
      <Check size={16} />
      {children}
    </p>
  );
}
