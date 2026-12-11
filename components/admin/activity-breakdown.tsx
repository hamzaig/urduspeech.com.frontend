"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Play, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type {
  AdminActivity,
  AdminActivityItem,
  AdminActivityMetric,
  AdminVideoLink,
} from "@/lib/contracts";

const headings: Record<AdminActivityMetric, string> = {
  activeUsers: "Active users",
  signedInUsers: "Who signed in",
  newUsers: "Who signed up",
  projectsCreated: "Projects by user",
  videosRendered: "Videos by user",
  completedExports: "Exports by user",
};
const countUnit: Record<AdminActivityMetric, [string, string]> = {
  activeUsers: ["activity", "activities"],
  signedInUsers: ["sign-in", "sign-ins"],
  newUsers: ["sign-up", "sign-ups"],
  projectsCreated: ["project", "projects"],
  videosRendered: ["video", "videos"],
  completedExports: ["export", "exports"],
};
const kindLabel: Record<AdminActivityItem["kind"], string> = {
  sign_in: "Signed in",
  sign_up: "Signed up",
  project: "Created project",
  video: "Rendered video",
  export: "Exported",
};
const when = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const plural = (n: number, [one, many]: [string, string]) =>
  n.toLocaleString("en") + " " + (n === 1 ? one : many);

/** Per-user list behind one overview card, for the overview's current range. */
export function ActivityBreakdown({
  metric,
  query,
  onClose,
}: {
  metric: AdminActivityMetric;
  query: string;
  onClose: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data?: AdminActivity;
    failed?: boolean;
  } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [video, setVideo] = useState<AdminActivityItem | null>(null);
  const key = metric + "|" + query + "|" + attempt;
  useEffect(() => {
    const controller = new AbortController();
    api<AdminActivity>(
      "/v1/admin/overview/activity?" + query + "&metric=" + metric,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, failed: true });
      });
    return () => controller.abort();
  }, [key, metric, query]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  return (
    <section
      className="ops-surface ops-breakdown"
      aria-labelledby="breakdown-title"
    >
      <div className="ops-surface-head">
        <div>
          <h2 id="breakdown-title">{headings[metric]}</h2>
          {data && (
            <span>
              {plural(data.totalEvents, countUnit[metric])} from{" "}
              {plural(data.totalUsers, ["user", "users"])}
              {data.totalUsers > data.users.length &&
                " · top " + data.users.length + " shown"}
            </span>
          )}
        </div>
        <button
          type="button"
          className="ops-icon-button"
          onClick={onClose}
          aria-label="Close breakdown"
          title="Close"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      {!current ? (
        <p className="ops-empty" role="status">
          Loading…
        </p>
      ) : current.failed || !data ? (
        <p role="alert" className="ops-banner ops-breakdown-banner">
          Couldn’t load this breakdown.{" "}
          <button type="button" onClick={() => setAttempt((v) => v + 1)}>
            Try again
          </button>
        </p>
      ) : !data.users.length ? (
        <p className="ops-empty">Nothing in this period.</p>
      ) : (
        <ul className="ops-breakdown-users">
          {data.users.map((user) => {
            const expanded = open === user.id;
            return (
              <li key={user.id}>
                <div className="ops-breakdown-user">
                  <button
                    type="button"
                    className="ops-breakdown-toggle"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : user.id)}
                  >
                    <span className="ops-person">
                      <span aria-hidden="true" className="ops-initial">
                        {(user.name?.trim() || user.email)
                          .slice(0, 1)
                          .toLocaleUpperCase()}
                      </span>
                      <span>
                        {user.name && <strong>{user.name}</strong>}
                        <span>{user.email}</span>
                      </span>
                    </span>
                    <span className="ops-breakdown-count">
                      <strong>{plural(user.count, countUnit[metric])}</strong>
                      <small>
                        Last{" "}
                        <time dateTime={user.lastAt}>
                          {when.format(new Date(user.lastAt))}
                        </time>{" "}
                        UTC
                      </small>
                    </span>
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className="ops-breakdown-chevron"
                    />
                  </button>
                  <Link
                    className="ops-table-link"
                    href={"/admin/users?user=" + encodeURIComponent(user.id)}
                    aria-label={"Open " + user.email + " in Users"}
                    title="Open user"
                  >
                    <ArrowRight size={16} />
                  </Link>
                </div>
                {expanded && (
                  <table className="ops-breakdown-items">
                    <thead>
                      <tr>
                        <th scope="col">Time (UTC)</th>
                        <th scope="col">Activity</th>
                        <th scope="col">
                          <span className="ops-visually-hidden">Watch</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {user.items.map((item, i) => (
                        <tr key={i}>
                          <td>
                            <time dateTime={item.at}>
                              {when.format(new Date(item.at))}
                            </time>
                          </td>
                          <td>
                            {kindLabel[item.kind]}
                            {item.format && item.kind === "export"
                              ? " " + item.format.toUpperCase()
                              : ""}
                            {item.projectTitle && (
                              <>
                                {" · "}
                                <strong>{item.projectTitle}</strong>
                              </>
                            )}
                          </td>
                          <td>
                            {item.kind === "video" && item.exportId && (
                              <button
                                type="button"
                                className="ops-secondary ops-watch"
                                onClick={() => setVideo(item)}
                              >
                                <Play size={14} aria-hidden="true" /> Watch
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {expanded && user.count > user.items.length && (
                  <p className="ops-breakdown-more">
                    Showing the newest {user.items.length} of {user.count}.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {video?.exportId && (
        <VideoDialog
          exportId={video.exportId}
          title={video.projectTitle ?? "Video"}
          onClose={() => setVideo(null)}
        />
      )}
    </section>
  );
}

function VideoDialog({
  exportId,
  title,
  onClose,
}: {
  exportId: string;
  title: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<
    { url: string } | { error: string } | null
  >(null);
  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    api<AdminVideoLink>(`/v1/admin/videos/${exportId}/play`, {
      signal: controller.signal,
    })
      .then((link) => {
        if (!controller.signal.aborted) setState({ url: link.url });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState({
          error:
            error instanceof ApiError && error.status === 410
              ? "This video has expired and was removed from storage."
              : error instanceof ApiError && error.status === 404
                ? "This video no longer exists."
                : "Couldn’t load the video.",
        });
      });
    return () => controller.abort();
  }, [exportId]);
  return (
    <dialog
      ref={dialog}
      className="ops-video-dialog"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
    >
      <div className="ops-surface-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="ops-icon-button"
          onClick={() => dialog.current?.close()}
          aria-label="Close video"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      {!state ? (
        <p className="ops-empty" role="status">
          Loading video…
        </p>
      ) : "error" in state ? (
        <p role="alert" className="ops-empty">
          {state.error}
        </p>
      ) : (
        <video src={state.url} controls autoPlay playsInline />
      )}
    </dialog>
  );
}
