"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { isAdminUserId } from "@/lib/admin-navigation";
import { api, ApiError, minutes, money, mutation } from "@/lib/api";
import { jobFailure, processingFailure } from "@/lib/processing-failure";
import type { AdminUser, AdminUserDetail, AdminUsers } from "@/lib/contracts";
import { Saved } from "@/components/common";
import {
  mergeRows,
  Panel,
  PanelError,
  panelFailure,
  PanelTime,
  RecentSignIn,
  usePanelRead,
} from "./panel-shared";

const searchLimit = 200;
const filters = {
  all: "All users and registrations",
  paid: "Paid plans",
  free: "Free plan",
  unverified: "Email not verified",
  blocked: "Blocked",
} as const;
type Filter = keyof typeof filters;
type DirectoryPage = AdminUsers & { filter: Filter };

function appendUsers(old: DirectoryPage, next: DirectoryPage) {
  const users = mergeRows(old.users, next.users, (user) => user.id);
  const provisionedEmails = new Set(users.map((user) => user.email));
  return {
    ...next,
    users,
    pendingRegistrations: mergeRows(
      old.pendingRegistrations,
      next.pendingRegistrations,
      (registration) => registration.email,
    ).filter((registration) => !provisionedEmails.has(registration.email)),
  };
}

function matchesFilter(user: AdminUser, filter: Filter) {
  switch (filter) {
    case "paid":
      return user.plan.code !== "free";
    case "free":
      return user.plan.code === "free";
    case "unverified":
      return !user.emailVerified;
    case "blocked":
      return user.blocked;
    default:
      return true;
  }
}

export function UserDirectory({ fresh }: { fresh: boolean }) {
  return (
    <Suspense fallback={<p role="status">Loading users…</p>}>
      <LinkedDirectory fresh={fresh} />
    </Suspense>
  );
}

function LinkedDirectory({ fresh }: { fresh: boolean }) {
  const params = useSearchParams();
  const id = params?.get("user");
  if (id != null) {
    if (!isAdminUserId(id))
      return (
        <Panel id="users" title="Account details" actions={<DirectoryLink />}>
          <p role="alert">
            Invalid user link. Open the directory to find the account.
          </p>
        </Panel>
      );
    return <SelectedUser key={id} id={id} fresh={fresh} />;
  }
  const initial = (params?.get("q") ?? "").trim().slice(0, searchLimit);
  return <DirectoryPanel key={initial} initial={initial} fresh={fresh} />;
}

function DirectoryLink() {
  return (
    <Link href="/admin/users" prefetch={false}>
      Back to all users
    </Link>
  );
}

const missingUser = "This account could not be found.";
type UserSnapshot = (id: string, user: AdminUser | null) => void;

export async function readUserDetail(id: string, signal: AbortSignal) {
  try {
    return await api<AdminUserDetail>(`/v1/admin/users/${id}`, { signal });
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 404 &&
      error.code === "USER_NOT_FOUND"
    )
      return null;
    throw error;
  }
}

function useUserDetail(id: string, publish?: UserSnapshot) {
  const read = useCallback(
    async (_cursor: string | null, signal: AbortSignal) => {
      const detail = await readUserDetail(id, signal);
      if (!signal.aborted) publish?.(id, detail?.user ?? null);
      return detail;
    },
    [id, publish],
  );
  return usePanelRead(read);
}

function SelectedUser({ id, fresh }: { id: string; fresh: boolean }) {
  const [notice, setNotice] = useState("");
  const clearMissingNotice = useCallback<UserSnapshot>((_id, user) => {
    if (!user) setNotice("");
  }, []);
  const detail = useUserDetail(id, clearMissingNotice);
  const user = detail.page?.user;
  return (
    <Panel
      id="users"
      title="Account details"
      actions={
        <>
          <DirectoryLink />
          <button
            type="button"
            className="ops-secondary"
            onClick={() => void detail.load()}
          >
            Refresh user
          </button>
        </>
      }
    >
      {!fresh && (
        <RecentSignIn section="users">
          Changing plans or account access requires a recent sign-in.
        </RecentSignIn>
      )}
      {user && notice && <Saved>{notice}</Saved>}
      {user ? (
        <div className="ops-rows">
          <UserRow user={user} expanded>
            <UserDetails
              user={user}
              fresh={fresh}
              resource={detail}
              changed={(updated, message) => {
                detail.setPage(
                  (current) => current && { ...current, user: updated },
                );
                setNotice(message);
              }}
            />
          </UserRow>
        </div>
      ) : (
        <>
          <PanelError
            message={detail.error || (detail.pending ? "" : missingUser)}
            section="users"
            retry={() => void detail.load()}
          />
          {detail.pending && <p role="status">Loading user details…</p>}
        </>
      )}
    </Panel>
  );
}

export function reconcileDirectoryUsers(
  users: AdminUser[],
  snapshots: ReadonlyMap<string, AdminUser | null>,
  filter: Filter,
) {
  return users.flatMap((user) => {
    if (!snapshots.has(user.id)) return [user];
    const current = snapshots.get(user.id);
    return current && matchesFilter(current, filter) ? [current] : [];
  });
}

function DirectoryPanel({
  initial,
  fresh,
}: {
  initial: string;
  fresh: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const [query, setQuery] = useState(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [notice, setNotice] = useState("");
  const [missing, setMissing] = useState(false);
  const [revision, setRevision] = useState(0);
  const snapshots = useRef(new Map<string, AdminUser | null>());
  const read = useCallback(
    async (
      cursor: string | null,
      signal: AbortSignal,
    ): Promise<DirectoryPage> => {
      const params = new URLSearchParams(cursor ?? "");
      if (cursor === null) snapshots.current.clear();
      if (query) params.set("q", query);
      if (filter !== "all") params.set("filter", filter);
      const result = await api<AdminUsers>(
        "/v1/admin/users" + (params.size ? "?" + params : ""),
        { signal },
      );
      return {
        ...result,
        filter,
        pendingRegistrations: result.pendingRegistrations ?? [],
        users: reconcileDirectoryUsers(result.users, snapshots.current, filter),
      };
    },
    [query, filter],
  );
  const { page, setPage, pending, error, load, reloadPending } = usePanelRead(
    read,
    appendUsers,
  );

  const publish = useCallback<UserSnapshot>(
    (id, user) => {
      snapshots.current.set(id, user);
      if (!user) {
        setMissing(true);
        setNotice("");
      }
      setPage(
        (current) =>
          current && {
            ...current,
            users: reconcileDirectoryUsers(
              current.users,
              snapshots.current,
              current.filter,
            ),
          },
      );
    },
    [setPage],
  );

  function refresh() {
    setMissing(false);
    setRevision((value) => value + 1);
    void load();
  }

  function changed(updated: AdminUser, message: string) {
    if (snapshots.current.get(updated.id) === null) return;
    snapshots.current.set(updated.id, updated);
    setNotice(message);
    // An outstanding list or pagination read may predate this write.
    reloadPending();
    setPage((current) => {
      const previous = current?.users.find((user) => user.id === updated.id);
      if (!current || !previous) return current;
      return {
        ...current,
        totals: {
          ...current.totals,
          paid:
            current.totals.paid +
            Number(updated.plan.code !== "free") -
            Number(previous.plan.code !== "free"),
          blocked:
            current.totals.blocked +
            Number(updated.blocked) -
            Number(previous.blocked),
        },
        users: current.users
          .map((user) => (user.id === updated.id ? updated : user))
          .filter(
            (user) =>
              user.id !== updated.id || matchesFilter(updated, current.filter),
          ),
      };
    });
  }

  const shown = page ? page.users.length + page.pendingRegistrations.length : 0;
  return (
    <Panel
      id="users"
      title="Account lookup"
      description="Look up registrations, account status, usage and payments. Transcripts and media stay private."
      actions={
        <button type="button" className="ops-secondary" onClick={refresh}>
          Refresh users
        </button>
      }
    >
      <form
        className="ops-user-filters"
        role="search"
        aria-label="User directory"
        onSubmit={(e) => {
          e.preventDefault();
          const submitted = draft.trim();
          setDraft(submitted);
          setNotice("");
          setMissing(false);
          if (submitted === query) refresh();
          else setQuery(submitted);
        }}
      >
        <label className="ops-field">
          Search users
          <input
            type="search"
            value={draft}
            maxLength={searchLimit}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Email or name"
          />
        </label>
        <label className="ops-field">
          Filter users
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as Filter);
              setNotice("");
              setMissing(false);
            }}
          >
            {Object.entries(filters).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Search</button>
      </form>
      {page && (
        <dl className="ops-user-totals" aria-label="Accounts and registrations">
          <div>
            <dt>Provisioned users</dt>
            <dd>{page.totals.users.toLocaleString()}</dd>
          </div>
          {page.totals.pendingRegistrations !== undefined && (
            <div>
              <dt>Awaiting email verification</dt>
              <dd>{page.totals.pendingRegistrations.toLocaleString()}</dd>
            </div>
          )}
          <div>
            <dt>On a paid plan</dt>
            <dd>{page.totals.paid.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Blocked</dt>
            <dd>{page.totals.blocked.toLocaleString()}</dd>
          </div>
        </dl>
      )}
      {!fresh && (
        <RecentSignIn section="users">
          Changing plans or account access requires a recent sign-in.
        </RecentSignIn>
      )}
      {notice && <Saved>{notice}</Saved>}
      <PanelError message={error} section="users" />
      {missing && (
        <p role="alert">
          {missingUser} <DirectoryLink />
        </p>
      )}
      <p className="ops-status" role="status">
        {pending
          ? "Loading users…"
          : page &&
            (shown
              ? `${shown} ${shown === 1 ? "entry" : "entries"} shown.`
              : "No matches.")}
      </p>
      {page && shown > 0 && (
        <div className="ops-rows">
          {page.users.map((user) => (
            <UserRow key={user.id} user={user}>
              {(open) => (
                <DirectoryUserDetails
                  user={user}
                  fresh={fresh}
                  changed={changed}
                  open={open}
                  revision={revision}
                  publish={publish}
                />
              )}
            </UserRow>
          ))}
          {page.pendingRegistrations.map((registration) => (
            <article key={registration.email} className="ops-entry">
              <span className="ops-identity">
                <strong>{registration.email}</strong>
                <small dir="auto">{registration.name || "No name"}</small>
              </span>
              <span className="ops-badge ops-warning">
                Awaiting email verification
              </span>
              <small>
                Registered <PanelTime value={registration.createdAt} />
              </small>
            </article>
          ))}
        </div>
      )}
      {page?.nextBefore && (
        <button
          type="button"
          className="ops-secondary"
          disabled={pending}
          onClick={() => {
            const params = new URLSearchParams({ before: page.nextBefore! });
            if (page.nextBeforeKey) params.set("beforeKey", page.nextBeforeKey);
            void load(params.toString());
          }}
        >
          Load more entries
        </button>
      )}
    </Panel>
  );
}

type UserRowProps = {
  user: AdminUser;
  fresh: boolean;
  changed: (user: AdminUser, message: string) => void;
};

function UserRow({
  user,
  expanded = false,
  children,
}: {
  user: AdminUser;
  expanded?: boolean;
  children: ReactNode | ((open: boolean) => ReactNode);
}) {
  const [visited, setVisited] = useState(expanded);
  const [open, setOpen] = useState(expanded);
  return (
    <details
      className="ops-disclosure"
      open={expanded || undefined}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) setVisited(true);
      }}
    >
      <summary>
        <span className="ops-identity">
          <strong>{user.email}</strong>
          <small dir="auto">{user.name || "No name"}</small>
        </span>
        <span className="ops-badges">
          <span className="ops-badge">{user.plan.name}</span>
          {user.blocked && (
            <span className="ops-badge ops-negative">Blocked</span>
          )}
          {!user.emailVerified && (
            <span className="ops-badge ops-warning">Email unverified</span>
          )}
        </span>
      </summary>
      {visited && (typeof children === "function" ? children(open) : children)}
    </details>
  );
}

export function refreshExpandedUser(
  open: boolean,
  revision: number,
  seen: { current: number },
  reload: () => void,
) {
  if (open && seen.current !== revision) {
    seen.current = revision;
    reload();
  }
}

function DirectoryUserDetails({
  open,
  revision,
  publish,
  ...props
}: UserRowProps & { open: boolean; revision: number; publish: UserSnapshot }) {
  const resource = useUserDetail(props.user.id, publish);
  const seen = useRef(revision);
  const { load } = resource;
  useEffect(() => {
    refreshExpandedUser(open, revision, seen, load);
  }, [open, revision, load]);
  return <UserDetails {...props} resource={resource} />;
}

type Job = AdminUserDetail["recentJobs"][number];
type Timings = NonNullable<Job["stageTimings"]>;

function durationLabel(ms: number) {
  if (ms < 1) return "<1 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) return `${Number((ms / 1000).toFixed(1))} s`;
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function stageLabel(timing?: Timings["audioPrep"]) {
  if (timing?.status === "in_progress") return "In progress";
  if (timing?.status === "retrying") return "Waiting to retry";
  if (timing?.status === "pending") return "Not started";
  if (
    timing?.status === "measured" &&
    typeof timing.durationMs === "number" &&
    Number.isFinite(timing.durationMs) &&
    timing.durationMs > 0
  )
    return durationLabel(timing.durationMs);
  return "Unavailable";
}

export function RecentJob({
  job,
}: {
  job: Omit<Job, "stageTimings"> & { stageTimings?: Timings };
}) {
  const timings = job.stageTimings;
  const render = timings?.mp4Render;
  return (
    <li>
      <PanelTime value={job.createdAt} /> · {job.state.replaceAll("_", " ")}
      {job.durationSeconds !== null &&
        job.durationSeconds > 0 &&
        ` · Source length ${durationLabel(job.durationSeconds * 1000)}`}
      {job.errorCode && <div>{jobFailure(job)?.title}</div>}
      <details>
        <summary>Stage timings</summary>
        <dl className="ops-facts">
          <div>
            <dt>Queue wait</dt>
            <dd>{stageLabel(timings?.queueWait)}</dd>
          </div>
          <div>
            <dt>Audio prep</dt>
            <dd>{stageLabel(timings?.audioPrep)}</dd>
          </div>
          <div>
            <dt>Transcription</dt>
            <dd>{stageLabel(timings?.transcription)}</dd>
          </div>
          <div>
            <dt>{render ? "Latest MP4 render" : "MP4 render"}</dt>
            <dd>
              {render === null
                ? "No render requested"
                : stageLabel(render?.timing)}
              {render && (
                <small>
                  {" "}
                  · {render.state} · <code>{render.renderId}</code>
                </small>
              )}
            </dd>
          </div>
        </dl>
        <p>
          Job <code>{job.id}</code> · Stage times include waits between retries.
        </p>
      </details>
    </li>
  );
}

function UserDetails({
  user,
  fresh,
  changed,
  resource,
}: UserRowProps & { resource: ReturnType<typeof useUserDetail> }) {
  const { page: detail, pending, error: detailError, load } = resource;
  const [plan, setPlan] = useState("starter");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const intent = useRef<{ identity: string; key: string } | null>(null);
  async function loginAs() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/v1/admin/users/${user.id}/impersonate`, mutation("POST", {}));
      // A full load so every part of the studio starts from the user's session.
      window.location.assign("/studio");
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "IMPERSONATION_SELF"
          ? "This is your own account."
          : panelFailure(e),
      );
      setBusy(false);
    }
  }
  async function act(action: "plan" | "block") {
    const block = !user.blocked;
    const confirmText =
      action === "plan"
        ? `Give ${user.email} the ${plan} plan free for one month?`
        : block
          ? `Block ${user.email}? They will be signed out and cannot use the app.`
          : `Unblock ${user.email}?`;
    if (!fresh || busy || !window.confirm(confirmText)) return;
    const body = action === "plan" ? { plan } : { blocked: block };
    const identity = JSON.stringify(body);
    if (intent.current?.identity !== identity)
      intent.current = { identity, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const updated = await api<AdminUser>(
        `/v1/admin/users/${user.id}/${action}`,
        mutation("POST", body, intent.current.key),
      );
      intent.current = null;
      changed(
        updated,
        action === "plan"
          ? `${updated.email} received the ${plan} plan for one month.`
          : block
            ? `${updated.email} was blocked and signed out.`
            : `${updated.email} was unblocked.`,
      );
      await load();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "PLAN_GRANT_CONFLICT"
          ? "This user already has a paid plan for this period."
          : e instanceof ApiError && e.code === "CANNOT_MODIFY_SELF"
            ? "You cannot block your own account."
            : panelFailure(e),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ops-detail">
      <PanelError
        message={detailError}
        retry={() => void load()}
        section="users"
      />
      {pending && <p role="status">Loading user details…</p>}
      {detail && (
        <>
          <dl className="ops-facts">
            <div>
              <dt>Joined</dt>
              <dd>
                <PanelTime value={user.createdAt} />
              </dd>
            </div>
            <div>
              <dt>Last recorded sign-in</dt>
              <dd>
                <PanelTime
                  value={user.lastLoginAt}
                  empty="No session on record"
                />
              </dd>
            </div>
            <div>
              <dt>Plan</dt>
              <dd>
                {detail.user.plan.name}
                {detail.user.plan.endsAt && (
                  <>
                    {" "}
                    until <PanelTime value={detail.user.plan.endsAt} />
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Minutes used / allowance</dt>
              <dd>
                {minutes(detail.usage.consumedSeconds)} /{" "}
                {minutes(detail.usage.allowanceSeconds)} min (
                {minutes(Math.max(0, detail.usage.remainingSeconds))} left)
              </dd>
            </div>
            <div>
              <dt>Projects / upload attempts</dt>
              <dd>
                {detail.counts.projects} / {detail.counts.uploads}
                {!!detail.counts.incompleteUploads &&
                  ` (${detail.counts.incompleteUploads} unfinished)`}
                {detail.counts.failedUploads > 0 &&
                  ` (${detail.counts.failedUploads} failed)`}
              </dd>
            </div>
            <div>
              <dt>Jobs by state</dt>
              <dd>
                {Object.entries(detail.jobs)
                  .map(([state, n]) => `${state.replaceAll("_", " ")}: ${n}`)
                  .join(", ") || "None"}
              </dd>
            </div>
          </dl>
          <div className="ops-history">
            <div>
              {!!detail.recentUploadRejections?.length && (
                <>
                  <h3>Recent rejected uploads</h3>
                  <ul>
                    {detail.recentUploadRejections.map((upload) => {
                      const reason = processingFailure(upload.errorCode);
                      return (
                        <li key={upload.uploadId}>
                          <PanelTime value={upload.rejectedAt} /> ·{" "}
                          {reason?.title ??
                            "The recording failed its upload check"}
                          {reason && <div>{reason.detail}</div>}
                          <small>
                            Upload <code>{upload.uploadId}</code>
                          </small>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <h3>Recent jobs</h3>
              {detail.recentJobs.length ? (
                <ul>
                  {detail.recentJobs.map((job) => (
                    <RecentJob key={job.id} job={job} />
                  ))}
                </ul>
              ) : (
                <p>Caption generation has not started.</p>
              )}
            </div>
            <div>
              <h3>Payments</h3>
              {detail.payments.length ? (
                <ul>
                  {detail.payments.map((payment) => (
                    <li key={payment.id}>
                      <PanelTime value={payment.createdAt} /> ·{" "}
                      {payment.plan ?? "—"} · {money(payment.amountMinor)} ·{" "}
                      {payment.provider} · {payment.status}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No payments.</p>
              )}
            </div>
          </div>
          <div className="ops-action-box">
            <h3>Account actions</h3>
            <PanelError message={error} section="users" />
            <div className="ops-actions">
              <label className="ops-field">
                Plan to give
                <select
                  value={plan}
                  onChange={(e) => setPlan(e.target.value)}
                  disabled={busy || !fresh}
                >
                  <option value="starter">Starter</option>
                  <option value="creator">Creator</option>
                  <option value="studio">Studio</option>
                </select>
              </label>
              <button
                type="button"
                disabled={busy || !fresh}
                onClick={() => void act("plan")}
              >
                Give plan for 1 month
              </button>
              <button
                type="button"
                className={user.blocked ? "ops-secondary" : "ops-destructive"}
                disabled={busy || !fresh}
                onClick={() => void act("block")}
              >
                {user.blocked ? "Unblock user" : "Block user"}
              </button>
              <button
                type="button"
                className="ops-secondary"
                disabled={busy}
                onClick={() => void loginAs()}
                title="Open the studio as this user for up to one hour"
              >
                Login as user
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
