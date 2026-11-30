"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, explain } from "@/lib/api";
import { operatorReturnPath } from "@/lib/admin-navigation";
import { ErrorNotice } from "@/components/common";

type WriteSection = "users" | "payments" | "compute" | "settings";
const reauthMessage = "A recent sign-in is required for this action.";

export function panelFailure(error: unknown) {
  if (error instanceof ApiError) {
    if (["ADMIN_REAUTH_REQUIRED", "RECENT_AUTH_REQUIRED"].includes(error.code))
      return reauthMessage;
    if (error.code === "USER_NOT_FOUND")
      return "This account could not be found.";
    if (error.code.includes("VERSION_CONFLICT"))
      return "This item changed in another session. Refresh it before saving again.";
    if (error.code === "COMPUTE_OPERATION_UNKNOWN")
      return "The test outcome is still being checked. Its sandbox must be confirmed stopped before another attempt.";
    if (error.code === "COMPUTE_OPERATION_BUSY")
      return "This test is still running. Wait, then try the same test again.";
  }
  return explain(error);
}

export function RecentSignIn({
  section,
  children,
}: {
  section: WriteSection;
  children: ReactNode;
}) {
  const userId = useSearchParams()?.get("user") ?? null;
  const destination = operatorReturnPath("/admin/" + section, userId);
  const next = destination.includes("?")
    ? encodeURIComponent(destination)
    : destination;
  return (
    <p className="ops-reauth">
      {children} <Link href={`/auth/sign-in?next=${next}`}>Sign in again</Link>
    </p>
  );
}

export function PanelError({
  message,
  section,
  retry,
}: {
  message: string;
  section?: WriteSection;
  retry?: () => void;
}) {
  if (!message) return null;
  if (message === reauthMessage && section)
    return (
      <div role="alert">
        <RecentSignIn section={section}>{message}</RecentSignIn>
      </div>
    );
  return <ErrorNotice message={message} retry={retry} />;
}

export function Panel({
  id,
  title,
  description,
  actions,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id + "-title"}
      className="ops-panel"
      tabIndex={-1}
    >
      <div className="ops-toolbar">
        <div>
          <h2 id={id + "-title"}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <div className="ops-actions">{actions}</div>
      </div>
      {children}
    </section>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
export function PanelTime({
  value,
  empty = "—",
}: {
  value: string | null;
  empty?: string;
}) {
  return value ? (
    <time dateTime={value}>{dateFormat.format(new Date(value))}</time>
  ) : (
    <>{empty}</>
  );
}

export function mergeRows<T>(
  previous: T[],
  next: T[],
  key: (item: T) => string,
) {
  const rows = new Map(previous.map((item) => [key(item), item]));
  for (const item of next) rows.set(key(item), item);
  return [...rows.values()];
}

// A refresh supersedes an in-flight page. A failed page leaves its cursor usable for retry.
export function usePanelRead<T>(
  fetchPage: (cursor: string | null, signal: AbortSignal) => Promise<T>,
  append?: (previous: T, next: T) => T,
) {
  const [page, setPage] = useState<T | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const pendingRead = useRef<(() => void) | null>(null);
  const mounted = useRef(false);
  const load = useCallback(
    async (cursor: string | null = null) => {
      if (!mounted.current) return;
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      pendingRead.current = () => void load(cursor);
      setPending(true);
      setError("");
      try {
        const next = await fetchPage(cursor, controller.signal);
        if (!controller.signal.aborted)
          setPage((old) =>
            cursor !== null && append && old !== null
              ? append(old, next)
              : next,
          );
      } catch (e) {
        if (!controller.signal.aborted) setError(panelFailure(e));
      } finally {
        if (!controller.signal.aborted) {
          pendingRead.current = null;
          setPending(false);
        }
      }
    },
    [fetchPage, append],
  );
  useEffect(() => {
    let live = true;
    mounted.current = true;
    setPage(null);
    // A discarded mount should never issue an operator read.
    queueMicrotask(() => {
      if (live) void load();
    });
    return () => {
      live = false;
      mounted.current = false;
      active.current?.abort();
      pendingRead.current = null;
    };
  }, [load]);
  return {
    page,
    setPage,
    pending,
    error,
    load,
    reloadPending: () => pendingRead.current?.(),
  };
}
