"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { api, mutation, explain } from "@/lib/api";
import type { Defaults, Session } from "@/lib/contracts";
import {
  newDeletionReceipt,
  rememberDeletion,
  deletionHeaders,
  downloadDeletionReceipt,
  type DeletionReceipt,
} from "@/lib/deletion";
import { PageTitle, ErrorNotice, Saved } from "@/components/common";
import { OutputOptions, type Preset } from "@/components/output-options";
import { feedbackCategories, sendFeedback } from "@/lib/feedback";
import { trackEvent } from "@/lib/analytics";
import "@/components/feedback.css";
export default function Settings() {
  const deletionIntent = useRef<DeletionReceipt | null>(null);
  const [value, setValue] = useState<Defaults | null>(null),
    [presets, setPresets] = useState<Preset[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [confirm, setConfirm] = useState(""),
    [leaveReason, setLeaveReason] = useState(""),
    [leaveNote, setLeaveNote] = useState(""),
    [reasonSent, setReasonSent] = useState(false),
    [deletion, setDeletion] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([
      api<Defaults>("/v1/me/defaults"),
      api<{ presets: Preset[] }>("/v1/caption-presets"),
    ])
      .then(([d, p]) => {
        if (live) {
          setValue(d);
          setPresets(p.presets);
        }
      })
      .catch((e) => {
        if (live) setError(explain(e));
      });
    return () => {
      live = false;
    };
  }, []);
  async function save() {
    if (!value) return;
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      setValue(
        await api<Defaults>("/v1/me/defaults", mutation("PATCH", value)),
      );
      setSaved(true);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (confirm !== "DELETE") return;
    setBusy(true);
    setError("");
    try {
      // The reason must be saved while the session still exists; it never blocks deletion.
      if (leaveReason && !reasonSent) {
        await sendFeedback({
          kind: "churn",
          category: leaveReason,
          message: leaveNote,
        })
          .then(() => setReasonSent(true))
          .catch(() => undefined);
        trackEvent("account_deletion_reason", {
          feedback_category: leaveReason,
        });
      }
      if (!deletionIntent.current) {
        const session = await api<Session>("/v1/session");
        deletionIntent.current = newDeletionReceipt(session.accountId);
      }
      rememberDeletion(deletionIntent.current);
      const result = await api<{ id: string }>("/v1/account", {
        method: "DELETE",
        headers: deletionHeaders(deletionIntent.current),
      });
      deletionIntent.current = { ...deletionIntent.current, id: result.id };
      rememberDeletion(deletionIntent.current);
      setDeletion(true);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page narrow">
      <PageTitle
        title="My defaults"
        description="Choose once. Change your choices for any upload."
      />
      {error && <ErrorNotice message={error} />}
      <section className="settings-panel">
        {value ? (
          <>
            <OutputOptions
              value={value}
              presets={presets}
              onChange={(v) => {
                setValue(v);
                setSaved(false);
              }}
              disabled={busy}
            />
            <button onClick={save} disabled={busy}>
              {busy ? "Saving…" : "Save my defaults"}
            </button>
            {saved && <Saved>Your defaults are saved.</Saved>}
          </>
        ) : (
          <p className="loading">
            {error ? "Your defaults could not load." : "Loading your defaults…"}
          </p>
        )}
      </section>
      <section className="danger-zone">
        <h2>Delete your account</h2>
        <p>
          This starts permanent deletion of your account and project media.
          Downloads will stop being available. Sign in again first if your
          session is no longer fresh.
        </p>
        {deletion ? (
          <>
            <Saved>
              Account deletion has been requested. You have been signed out.
            </Saved>
            <div className="actions">
              <Link href="/deletion-status" className="button secondary">
                Check deletion status
              </Link>
              <button
                className="text-button"
                onClick={() =>
                  deletionIntent.current &&
                  downloadDeletionReceipt(deletionIntent.current)
                }
              >
                Save deletion receipt
              </button>
            </div>
          </>
        ) : (
          <>
            <fieldset className="feedback-reasons" disabled={busy}>
              <legend>Why are you leaving? (optional)</legend>
              {feedbackCategories.churn.map(([key, label]) => (
                <label
                  key={key}
                  className={
                    "feedback-chip" + (leaveReason === key ? " active" : "")
                  }
                >
                  <input
                    type="radio"
                    name="leave-reason"
                    value={key}
                    checked={leaveReason === key}
                    onChange={() => setLeaveReason(key)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            {leaveReason && (
              <label className="field">
                Anything we could have done better? (optional)
                <textarea
                  dir="auto"
                  rows={2}
                  maxLength={2000}
                  value={leaveNote}
                  onChange={(e) => setLeaveNote(e.target.value)}
                />
              </label>
            )}
            <label className="field">
              Type DELETE to confirm
              <input
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
              />
            </label>
            <button
              className="danger"
              onClick={remove}
              disabled={busy || confirm !== "DELETE"}
            >
              Delete my account
            </button>
          </>
        )}
      </section>
    </div>
  );
}
