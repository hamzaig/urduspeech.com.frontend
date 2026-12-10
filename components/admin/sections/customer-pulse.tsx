"use client";

import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import {
  categoryLabel,
  feedbackKindLabels,
  type FrictionSummary,
} from "@/lib/feedback";
import { Panel, PanelError, PanelTime, usePanelRead } from "./panel-shared";

const ranges = [1, 7, 30] as const;

/** Everything that says customers are struggling: feedback, ratings, limits hit, failures and stalls. */
export function CustomerPulse() {
  const [days, setDays] = useState<(typeof ranges)[number]>(7);
  const read = useCallback(
    (_cursor: string | null, signal: AbortSignal) =>
      api<FrictionSummary>(`/v1/admin/friction?days=${days}`, { signal }),
    [days],
  );
  const { page: s, pending, error, load } = usePanelRead(read);

  return (
    <Panel
      id="customer-pulse"
      title="Where customers struggle"
      description="Built from feedback, ratings, blocked requests, failed jobs and unfinished journeys."
      actions={
        <>
          <label>
            Period{" "}
            <select
              value={days}
              onChange={(e) =>
                setDays(Number(e.target.value) as (typeof ranges)[number])
              }
            >
              {ranges.map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "Last 24 hours" : `Last ${d} days`}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ops-secondary"
            onClick={() => void load()}
          >
            Refresh pulse
          </button>
        </>
      }
    >
      {error && <PanelError message={error} retry={() => void load()} />}
      {!s ? (
        <p className="ops-status" role="status">
          {pending ? "Loading…" : "No data."}
        </p>
      ) : (
        <>
          <dl className="ops-facts">
            <div>
              <dt>Open feedback</dt>
              <dd>{s.openFeedback}</dd>
            </div>
            <div>
              <dt>Caption quality</dt>
              <dd>
                {s.captionQuality.ratings} ratings
                {s.captionQuality.average !== null &&
                  `, avg ${s.captionQuality.average}/5`}
                , {s.captionQuality.negative} negative
              </dd>
            </div>
            <div>
              <dt>Video ratings</dt>
              <dd>
                {s.renderRatings.ratings}
                {s.renderRatings.average !== null &&
                  `, avg ${s.renderRatings.average}/5`}
                , {s.renderRatings.low} low
              </dd>
            </div>
            <div>
              <dt>Signed up, never uploaded</dt>
              <dd>{s.stalls.signedUpNoProject}</dd>
            </div>
            <div>
              <dt>Transcribed, never exported</dt>
              <dd>{s.stalls.transcribedNoOutput}</dd>
            </div>
            <div>
              <dt>Checkouts not paid</dt>
              <dd>{s.stalls.checkoutNotPaid}</dd>
            </div>
          </dl>

          <h3>Users needing attention</h3>
          {s.attention.length ? (
            <table className="ops-table">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Signals</th>
                  <th scope="col">Score</th>
                  <th scope="col">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {s.attention.map((a) => (
                  <tr key={a.userId}>
                    <td>
                      <a href={`/admin/users?user=${a.userId}`}>{a.email}</a>
                    </td>
                    <td>{a.signals.join(", ")}</td>
                    <td>{a.score}</td>
                    <td>
                      <PanelTime value={a.lastSeenAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="ops-status">Nobody needs attention in this period.</p>
          )}

          <h3>Blocked by limits or errors</h3>
          {s.friction.length ? (
            <ul>
              {s.friction.map((f) => (
                <li key={f.code}>
                  <code>{f.code}</code>: {f.count} times, {f.users}{" "}
                  {f.users === 1 ? "user" : "users"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ops-status">None.</p>
          )}

          <h3>Failures</h3>
          {s.failures.length ? (
            <ul>
              {s.failures.map((f) => (
                <li key={f.kind + f.code}>
                  {f.kind === "job" ? "Transcription" : "Video render"}{" "}
                  <code>{f.code}</code>: {f.count}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ops-status">None.</p>
          )}

          <h3>Feedback by topic</h3>
          {s.feedback.length ? (
            <ul>
              {s.feedback.map((f) => (
                <li key={f.kind + f.category}>
                  {feedbackKindLabels[f.kind]}:{" "}
                  {categoryLabel(f.kind, f.category)} ({f.count})
                </li>
              ))}
            </ul>
          ) : (
            <p className="ops-status">No feedback in this period.</p>
          )}
        </>
      )}
    </Panel>
  );
}
