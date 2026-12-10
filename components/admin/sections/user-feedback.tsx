"use client";

import { useCallback, useState } from "react";
import { api, mutation } from "@/lib/api";
import {
  categoryLabel,
  feedbackKindLabels,
  type AdminFeedbackItem,
  type AdminFeedbackPage,
  type FeedbackKind,
  type FeedbackStatus,
} from "@/lib/feedback";
import {
  mergeRows,
  Panel,
  PanelError,
  panelFailure,
  PanelTime,
  usePanelRead,
} from "./panel-shared";

const kinds: FeedbackKind[] = [
  "problem",
  "quality",
  "idea",
  "general",
  "churn",
];
const statuses: FeedbackStatus[] = ["new", "seen", "resolved"];
const contextLabels: Record<string, string> = {
  path: "Page",
  stage: "Stage",
  errorCode: "Error",
  supportId: "Support reference",
  jobId: "Job ID",
  renderId: "Render ID",
  viewport: "Screen",
  userAgent: "Browser",
  appVersion: "App version",
};

function appendFeedback(old: AdminFeedbackPage, next: AdminFeedbackPage) {
  return {
    ...next,
    items: mergeRows(old.items, next.items, (item) => item.id),
  };
}

function FeedbackRow({
  item,
  onSaved,
}: {
  item: AdminFeedbackItem;
  onSaved: (item: AdminFeedbackItem) => void;
}) {
  const [note, setNote] = useState(item.operatorNote ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(change: {
    status?: FeedbackStatus;
    operatorNote?: string | null;
  }) {
    setSaving(true);
    setError("");
    try {
      await api(`/v1/admin/feedback/${item.id}`, mutation("PATCH", change));
      onSaved({
        ...item,
        ...(change.status ? { status: change.status } : {}),
        ...(change.operatorNote !== undefined
          ? { operatorNote: change.operatorNote }
          : {}),
      });
    } catch (e) {
      setError(panelFailure(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="ops-entry">
      <div className="render-feedback-summary">
        <h3 dir="auto" tabIndex={-1}>
          {feedbackKindLabels[item.kind]} ·{" "}
          {categoryLabel(item.kind, item.category)}
        </h3>
        <span
          className={"ops-badge" + (item.status === "new" ? " ops-accent" : "")}
        >
          {item.status}
          {item.rating !== null && (
            <>
              {" "}
              · <strong>{item.rating}/5</strong>
            </>
          )}
        </span>
      </div>
      <dl className="ops-facts">
        <div className="render-feedback-comment">
          <dt>Message</dt>
          <dd dir="auto">
            {item.message?.trim() ? item.message : "No message"}
          </dd>
        </div>
        <div>
          <dt>User</dt>
          <dd>
            <a href={`/admin/users?user=${item.userId}`}>{item.userEmail}</a>
          </dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>
            <PanelTime value={item.createdAt} />
          </dd>
        </div>
        {item.projectId && (
          <div>
            <dt>Project</dt>
            <dd dir="auto">{item.projectTitle ?? item.projectId}</dd>
          </div>
        )}
        {Object.entries(item.context).map(([key, value]) => (
          <div key={key}>
            <dt>{contextLabels[key] ?? key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <label className="field">
        Team note
        <textarea
          rows={2}
          maxLength={2000}
          value={note}
          disabled={saving}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="ops-actions">
        {note !== (item.operatorNote ?? "") && (
          <button
            type="button"
            className="ops-secondary"
            disabled={saving}
            onClick={() => void save({ operatorNote: note.trim() || null })}
          >
            Save note
          </button>
        )}
        {statuses
          .filter((s) => s !== item.status)
          .map((s) => (
            <button
              key={s}
              type="button"
              className="ops-secondary"
              disabled={saving}
              onClick={() => void save({ status: s })}
            >
              Mark {s}
            </button>
          ))}
      </div>
      <PanelError message={error} />
    </li>
  );
}

export function UserFeedbackInbox() {
  const [kind, setKind] = useState<FeedbackKind | "">("");
  const [status, setStatus] = useState<FeedbackStatus | "">("new");
  const readPage = useCallback(
    (cursor: string | null, signal: AbortSignal) => {
      const params = new URLSearchParams({ limit: "25" });
      if (kind) params.set("kind", kind);
      if (status) params.set("status", status);
      if (cursor !== null) params.set("cursor", cursor);
      return api<AdminFeedbackPage>(`/v1/admin/feedback?${params}`, { signal });
    },
    [kind, status],
  );
  const { page, setPage, pending, error, load } = usePanelRead(
    readPage,
    appendFeedback,
  );
  const items = page?.items ?? [];
  const statusText = pending
    ? "Loading feedback…"
    : items.length
      ? `${items.length} ${items.length === 1 ? "item" : "items"} shown.`
      : "No feedback matches these filters.";

  return (
    <Panel
      id="user-feedback"
      title="Customer reports"
      description="Problem reports, caption-quality ratings, feature requests and reasons for leaving."
      actions={
        <>
          <label>
            Type{" "}
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as FeedbackKind | "")}
            >
              <option value="">All</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {feedbackKindLabels[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status{" "}
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FeedbackStatus | "")}
            >
              <option value="">All</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ops-secondary"
            onClick={() => void load()}
          >
            Refresh feedback
          </button>
        </>
      }
    >
      {error ? (
        <PanelError message={error} retry={() => void load()} />
      ) : (
        <p className="ops-status" role="status">
          {statusText}
        </p>
      )}
      {items.length > 0 && (
        <ul
          className="ops-rows render-feedback-list"
          role="list"
          aria-busy={pending}
        >
          {items.map((item) => (
            <FeedbackRow
              key={item.id}
              item={item}
              onSaved={(updated) =>
                setPage(
                  (current) =>
                    current && {
                      ...current,
                      items: current.items.map((i) =>
                        i.id === updated.id ? updated : i,
                      ),
                    },
                )
              }
            />
          ))}
        </ul>
      )}
      {page?.nextCursor && (
        <button
          type="button"
          className="ops-secondary"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) void load(page.nextCursor);
          }}
        >
          Load more
        </button>
      )}
    </Panel>
  );
}
