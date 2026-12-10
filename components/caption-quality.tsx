"use client";

import "./feedback.css";
import { useContext, useEffect, useState, type FormEvent } from "react";
import { Check, ThumbsDown, ThumbsUp } from "lucide-react";
import { explain } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import {
  FeedbackAvailable,
  feedbackCategories,
  sendFeedback,
} from "@/lib/feedback";

const storageKey = (jobId: string) => `urduspeech_caption_quality_${jobId}`;
const reasons = feedbackCategories.quality.filter(([key]) => key !== "good");

/** One quick question after captions are ready: were they right? Asked once per transcription. */
export function CaptionQualityPrompt({
  projectId,
  jobId,
}: {
  projectId: string;
  jobId: string;
}) {
  const available = useContext(FeedbackAvailable);
  const [phase, setPhase] = useState<"hidden" | "ask" | "why" | "sent">(
    "hidden",
  );
  const [category, setCategory] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      setPhase(localStorage.getItem(storageKey(jobId)) ? "hidden" : "ask");
    } catch {
      setPhase("ask");
    }
  }, [jobId]);

  function remember() {
    try {
      localStorage.setItem(storageKey(jobId), "1");
    } catch {
      // Private browsing: the question may come back next visit.
    }
  }

  async function send(rating: number, picked: string) {
    setSaving(true);
    setError("");
    try {
      await sendFeedback({
        kind: "quality",
        category: picked,
        rating,
        message: picked === "good" ? undefined : message,
        projectId,
        context: { jobId, stage: "review" },
      });
      trackEvent("caption_quality_rated", {
        quality_rating: rating,
        feedback_category: picked,
      });
      remember();
      setPhase("sent");
    } catch (e) {
      setError(explain(e));
    } finally {
      setSaving(false);
    }
  }

  function submitWhy(event: FormEvent) {
    event.preventDefault();
    if (category && !saving) void send(2, category);
  }

  if (!available || phase === "hidden") return null;
  if (phase === "sent")
    return (
      <p className="caption-quality" role="status">
        <Check size={16} aria-hidden="true" /> Thanks, this helps us improve
        your captions.
      </p>
    );
  if (phase === "ask")
    return (
      <div
        className="caption-quality"
        role="group"
        aria-label="Caption accuracy"
      >
        <p>How accurate are these captions?</p>
        <div className="caption-quality-actions">
          <button
            type="button"
            className="secondary"
            disabled={saving}
            onClick={() => void send(5, "good")}
          >
            <ThumbsUp size={16} aria-hidden="true" /> Good
          </button>
          <button
            type="button"
            className="secondary"
            disabled={saving}
            onClick={() => setPhase("why")}
          >
            <ThumbsDown size={16} aria-hidden="true" /> Needs work
          </button>
          <button
            type="button"
            className="text-button"
            disabled={saving}
            onClick={() => {
              remember();
              setPhase("hidden");
            }}
          >
            Not now
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  return (
    <form className="caption-quality" onSubmit={submitWhy} aria-busy={saving}>
      <fieldset className="feedback-reasons" disabled={saving}>
        <legend>What was wrong?</legend>
        {reasons.map(([key, label]) => (
          <label
            key={key}
            className={"feedback-chip" + (category === key ? " active" : "")}
          >
            <input
              type="radio"
              name="caption-quality-reason"
              value={key}
              checked={category === key}
              onChange={() => setCategory(key)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <textarea
        dir="auto"
        rows={2}
        maxLength={2000}
        disabled={saving}
        aria-label="Example of a wrong word or line (optional)"
        placeholder="Example: “Lahore” came out as “La hor” (optional)"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      <div className="caption-quality-actions">
        <button type="submit" disabled={!category || saving}>
          {saving ? "Sending…" : "Send"}
        </button>
        <button
          type="button"
          className="text-button"
          disabled={saving}
          onClick={() => setPhase("ask")}
        >
          Back
        </button>
      </div>
    </form>
  );
}
