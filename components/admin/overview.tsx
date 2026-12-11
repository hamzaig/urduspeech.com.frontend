"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Clapperboard,
  LogIn,
  ChevronRight,
  Clock3,
  CreditCard,
  Download,
  FolderOpen,
  Inbox,
  MessageSquareText,
  RefreshCw,
  Star,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import type { AdminActivityMetric, AdminOverview } from "@/lib/contracts";
import { ActivityBreakdown } from "./activity-breakdown";
import { ActivityChart } from "./activity-chart";

const count = (value: number) => value.toLocaleString("en");
const utcDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const utcTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function Metric({
  title,
  value,
  icon: Icon,
  detail,
  selected,
  onSelect,
}: {
  title: string;
  value: string;
  icon: LucideIcon;
  detail: string;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const body = (
    <>
      <div>
        <h2>{title}</h2>
        <Icon size={17} aria-hidden="true" />
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </>
  );
  if (!onSelect) return <div className="ops-metric">{body}</div>;
  return (
    <button
      type="button"
      className="ops-metric ops-metric-button"
      aria-pressed={selected}
      title={"See " + title.toLowerCase() + " by user"}
      onClick={onSelect}
    >
      {body}
    </button>
  );
}

type Range = { days: 1 | 7 | 30 } | { from: string; to: string };
const rangeQuery = (range: Range) =>
  "days" in range
    ? "days=" + range.days
    : "from=" + range.from + "&to=" + range.to;
const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
function rangeLabel(data: AdminOverview, range: Range) {
  if ("days" in range)
    return range.days === 1 ? "Today (UTC)" : "Last " + range.days + " days";
  const day = (value: string) =>
    shortDate.format(new Date(value + "T00:00:00Z"));
  return data.from === data.to
    ? day(data.from)
    : day(data.from) + " – " + day(data.to);
}
const todayUtc = () => new Date().toISOString().slice(0, 10);

function QueueLink({
  href,
  label,
  value,
  icon: Icon,
}: {
  href: string;
  label: string;
  value: number;
  icon: LucideIcon;
}) {
  return (
    <Link className="ops-queue-link" href={href}>
      <span className="ops-queue-icon">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span>{label}</span>
      <strong>{count(value)}</strong>
      <ChevronRight size={15} aria-hidden="true" />
    </Link>
  );
}

const cards: {
  metric: AdminActivityMetric;
  title: string;
  icon: LucideIcon;
}[] = [
  { metric: "activeUsers", title: "Active users", icon: Activity },
  { metric: "signedInUsers", title: "Signed-in users", icon: LogIn },
  { metric: "newUsers", title: "New users", icon: Users },
  { metric: "projectsCreated", title: "Projects created", icon: FolderOpen },
  { metric: "videosRendered", title: "Videos rendered", icon: Clapperboard },
  { metric: "completedExports", title: "Completed exports", icon: Download },
];

function OverviewData({
  data,
  range,
  query,
}: {
  data: AdminOverview;
  range: Range;
  query: string;
}) {
  const label = rangeLabel(data, range);
  const [metric, setMetric] = useState<AdminActivityMetric | null>(null);
  return (
    <>
      <div className="ops-metrics" aria-label={"Key metrics: " + label}>
        {cards.map((card) => (
          <Metric
            key={card.metric}
            title={card.title}
            icon={card.icon}
            value={count(data.metrics[card.metric])}
            detail={label}
            selected={metric === card.metric}
            onSelect={() =>
              setMetric((current) =>
                current === card.metric ? null : card.metric,
              )
            }
          />
        ))}
        <Metric
          title="Average rating"
          icon={Star}
          value={
            data.feedback.averageRating === null
              ? "—"
              : data.feedback.averageRating.toFixed(1) + " / 5"
          }
          detail={
            data.feedback.count
              ? count(data.feedback.count) +
                (data.feedback.count === 1
                  ? " render review"
                  : " render reviews")
              : "No render reviews in this period"
          }
        />
      </div>
      {metric && (
        <ActivityBreakdown
          key={metric + query}
          metric={metric}
          query={query}
          onClose={() => setMetric(null)}
        />
      )}
      <div className="ops-overview-grid">
        <section
          className="ops-surface ops-activity"
          aria-labelledby="activity-title"
        >
          <div className="ops-surface-head">
            <h2 id="activity-title">Project activity</h2>
            <span>Daily · UTC</span>
          </div>
          <ActivityChart key={data.from + data.to} days={data.daily} />
        </section>
        <section
          className="ops-surface ops-queues"
          aria-labelledby="queues-title"
        >
          <div className="ops-surface-head">
            <h2 id="queues-title">Work queues</h2>
            <Inbox size={17} aria-hidden="true" />
          </div>
          <QueueLink
            href="/admin/messages"
            label="Unread messages"
            value={data.queue.unreadMessages}
            icon={Inbox}
          />
          <QueueLink
            href="/admin/payments"
            label="Pending payments"
            value={data.queue.pendingPayments}
            icon={CreditCard}
          />
          <Link className="ops-feedback-link" href="/admin/feedback">
            <MessageSquareText size={17} aria-hidden="true" />
            View render feedback
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      </div>
      <section
        className="ops-surface ops-recent"
        aria-labelledby="recent-title"
      >
        <div className="ops-surface-head">
          <h2 id="recent-title">Recent sign-ups</h2>
          <Link href="/admin/users">
            All users <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        {data.recentUsers.length ? (
          <table>
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Joined (UTC)</th>
                <th scope="col">
                  <span className="ops-visually-hidden">User details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.recentUsers.map((user) => {
                const joined = new Date(user.createdAt);
                return (
                  <tr key={user.id}>
                    <td>
                      <div className="ops-person">
                        <span aria-hidden="true" className="ops-initial">
                          {(user.name?.trim() || user.email)
                            .slice(0, 1)
                            .toLocaleUpperCase()}
                        </span>
                        <span>
                          {user.name && <strong>{user.name}</strong>}
                          <span>{user.email}</span>
                        </span>
                      </div>
                    </td>
                    <td>
                      <time dateTime={user.createdAt}>
                        {utcDate.format(joined)}
                      </time>
                    </td>
                    <td>
                      <Link
                        className="ops-table-link"
                        href={
                          "/admin/users?user=" + encodeURIComponent(user.id)
                        }
                        aria-label={"View " + user.email}
                      >
                        <ArrowRight size={16} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="ops-empty">No sign-ups yet.</p>
        )}
      </section>
    </>
  );
}

export function Overview() {
  const [range, setRange] = useState<Range>({ days: 7 });
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState(() => {
    const to = todayUtc();
    const from = new Date(Date.parse(to) - 6 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return { from, to };
  });
  const query = rangeQuery(range);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{
    query: string;
    result: AdminOverview;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    api<AdminOverview>("/v1/admin/overview?" + query, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setData({ query, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, attempt]);
  const current = data && data.query === query ? data.result : null;
  return (
    <div className="ops-overview">
      <div className="ops-page-title">
        <div>
          <h1>Overview</h1>
          {current && (
            <p className="ops-snapshot">
              <Clock3 size={14} aria-hidden="true" />
              Updated {utcDate.format(new Date(current.asOf))} at{" "}
              {utcTime.format(new Date(current.asOf))} UTC
            </p>
          )}
        </div>
        <div className="ops-filters">
          <label>
            <CalendarDays size={16} aria-hidden="true" />
            <select
              aria-label="Reporting period"
              value={
                custom ? "custom" : "days" in range ? range.days : "custom"
              }
              onChange={(e) => {
                const value = e.target.value;
                if (value === "custom") {
                  setCustom(true);
                  return;
                }
                setCustom(false);
                setRange({ days: value === "1" ? 1 : value === "30" ? 30 : 7 });
              }}
            >
              <option value={1}>Today</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value="custom">Custom dates…</option>
            </select>
          </label>
          {custom && (
            <form
              className="ops-custom-range"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.from && draft.to && draft.from <= draft.to)
                  setRange({ from: draft.from, to: draft.to });
              }}
            >
              <input
                type="date"
                aria-label="From (UTC)"
                value={draft.from}
                max={draft.to || todayUtc()}
                required
                onChange={(e) =>
                  setDraft((d) => ({ ...d, from: e.target.value }))
                }
              />
              <span aria-hidden="true">–</span>
              <input
                type="date"
                aria-label="To (UTC)"
                value={draft.to}
                min={draft.from}
                max={todayUtc()}
                required
                onChange={(e) =>
                  setDraft((d) => ({ ...d, to: e.target.value }))
                }
              />
              <button type="submit" className="ops-secondary">
                Apply
              </button>
            </form>
          )}
          <button
            type="button"
            className="ops-refresh"
            onClick={() => setAttempt((v) => v + 1)}
            disabled={loading}
            aria-label="Refresh overview"
            title="Refresh overview"
          >
            <RefreshCw size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="ops-banner">
          Couldn’t load the latest overview.{" "}
          {current && "The previous snapshot is shown. "}
          <button type="button" onClick={() => setAttempt((v) => v + 1)}>
            Try again
          </button>
        </p>
      )}
      {current ? (
        <div className="ops-overview-data" aria-busy={loading}>
          <OverviewData data={current} range={range} query={query} />
        </div>
      ) : loading ? (
        <div className="ops-loading" role="status">
          Loading overview…
        </div>
      ) : null}
    </div>
  );
}
