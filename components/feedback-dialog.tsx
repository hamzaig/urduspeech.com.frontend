"use client";

import "./feedback.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { Check, MessageSquareWarning, X } from "lucide-react";
import { explain } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import {
  feedbackCategories,
  feedbackKindLabels,
  onFeedbackRequest,
  projectFromPath,
  sendFeedback,
  type FeedbackKind,
  type FeedbackRequest,
} from "@/lib/feedback";

const pickable: FeedbackKind[] = ["problem", "idea", "general"];
const prompts: Record<FeedbackKind, string> = {
  problem: "What happened? What did you expect instead?",
  quality: "Which words or lines were wrong?",
  idea: "What would you like UrduSpeech to do?",
  general: "Tell us what you think.",
  churn: "Anything we could have done better?",
};

/**
 * The studio-wide feedback dialog. Mounted once by the studio shell: a header button opens it,
 * and any studio screen can open it with openFeedback() (for example from an error notice).
 */
export function FeedbackCenter({ disabled }: { disabled?: boolean }) {
  const path = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState<FeedbackRequest | null>(null);

  useEffect(
    () =>
      onFeedbackRequest((next) => {
        setRequest(next);
      }),
    [],
  );
  useEffect(() => {
    if (request && !dialog.current?.open) dialog.current?.showModal();
  }, [request]);

  return (
    <>
      <button
        type="button"
        className="text-button feedback-trigger"
        disabled={disabled}
        onClick={() => setRequest({ kind: "problem" })}
      >
        <MessageSquareWarning size={16} aria-hidden="true" />
        Feedback
      </button>
      {request && (
        <dialog
          ref={dialog}
          className="feedback-dialog"
          aria-labelledby="feedback-dialog-title"
          onClose={() => setRequest(null)}
        >
          <FeedbackForm
            key={JSON.stringify(request)}
            request={{
              ...request,
              projectId: request.projectId ?? projectFromPath(path),
            }}
            onDone={() => dialog.current?.close()}
          />
        </dialog>
      )}
    </>
  );
}

function FeedbackForm({
  request,
  onDone,
}: {
  request: FeedbackRequest;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<FeedbackKind>(request.kind);
  const [category, setCategory] = useState(request.category ?? "");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const categories = feedbackCategories[kind];
  const needsWords =
    (kind === "problem" || kind === "idea") && category === "other";
  const fixedKind = !pickable.includes(request.kind);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!category || saving || (needsWords && !message.trim())) return;
    setSaving(true);
    setError("");
    try {
      await sendFeedback({
        kind,
        category,
        message,
        projectId: request.projectId,
        context: request.context,
      });
      trackEvent(
        kind === "problem" ? "problem_reported" : "feedback_submitted",
        {
          feedback_kind: kind,
          feedback_category: category,
          error_code: request.context?.errorCode,
        },
      );
      setSent(true);
    } catch (e) {
      setError(explain(e));
    } finally {
      setSaving(false);
    }
  }

  if (sent)
    return (
      <div className="feedback-sent">
        <div className="dialog-title">
          <h2 id="feedback-dialog-title">Thank you</h2>
          <button
            type="button"
            className="desk-menu"
            aria-label="Close"
            onClick={onDone}
          >
            <X size={18} />
          </button>
        </div>
        <p role="status">
          <Check size={16} aria-hidden="true" /> We received it.{" "}
          {kind === "problem"
            ? "We read every report and will look into this. If we need more details we will email you."
            : "Every message is read by the team."}
        </p>
        <button type="button" onClick={onDone}>
          Close
        </button>
      </div>
    );

  return (
    <form onSubmit={submit} aria-busy={saving}>
      <div className="dialog-title">
        <h2 id="feedback-dialog-title">{feedbackKindLabels[kind]}</h2>
        <button
          type="button"
          className="desk-menu"
          aria-label="Close feedback"
          disabled={saving}
          onClick={onDone}
        >
          <X size={18} />
        </button>
      </div>
      {!fixedKind && (
        <div
          className="feedback-kinds"
          role="radiogroup"
          aria-label="Feedback type"
        >
          {pickable.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              className={"feedback-chip" + (kind === k ? " active" : "")}
              disabled={saving}
              onClick={() => {
                setKind(k);
                setCategory("");
              }}
            >
              {feedbackKindLabels[k]}
            </button>
          ))}
        </div>
      )}
      <fieldset disabled={saving} className="feedback-categories">
        <legend>
          {kind === "problem" ? "What went wrong?" : "What is it about?"}
        </legend>
        {categories
          .filter(([key]) => !(kind === "quality" && key === "good"))
          .map(([key, label]) => (
            <label
              key={key}
              className={"feedback-chip" + (category === key ? " active" : "")}
            >
              <input
                type="radio"
                name="feedback-category"
                value={key}
                checked={category === key}
                onChange={() => setCategory(key)}
              />
              {label}
            </label>
          ))}
      </fieldset>
      <label htmlFor="feedback-message">
        Details <span>{needsWords ? "(required)" : "(optional)"}</span>
      </label>
      <textarea
        id="feedback-message"
        dir="auto"
        rows={4}
        maxLength={2000}
        disabled={saving}
        required={needsWords}
        placeholder={prompts[kind]}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <p className="feedback-note">
        We attach the page you are on and your browser type so we can find the
        problem. Your video and captions are not sent.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="feedback-actions">
        <button
          type="submit"
          disabled={!category || saving || (needsWords && !message.trim())}
        >
          {saving ? "Sending…" : "Send"}
        </button>
        <button
          type="button"
          className="text-button"
          disabled={saving}
          onClick={onDone}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
