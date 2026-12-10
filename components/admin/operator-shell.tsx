"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  AudioLines,
  ChevronRight,
  CreditCard,
  Inbox,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  MessageSquareText,
  MessageSquareWarning,
  Activity,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  mutation,
  operatorAccessLost,
  type LostOperatorAccess,
} from "@/lib/api";
import {
  adminSections,
  isAdminSection,
  operatorReturnPath,
  sectionIds,
  signInDestination,
} from "@/lib/admin-navigation";
import type { AdminSession } from "@/lib/contracts";

const SessionContext = createContext<AdminSession | null>(null);
export function useOperatorSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("The operator session is unavailable.");
  return session;
}

const icons = {
  users: Users,
  messages: Inbox,
  reports: MessageSquareWarning,
  pulse: Activity,
  feedback: MessageSquareText,
  payments: CreditCard,
  compute: Server,
  settings: SlidersHorizontal,
};

function Identity() {
  return (
    <span className="ops-brand">
      <span className="ops-brand-mark">
        <AudioLines size={23} aria-hidden="true" />
      </span>
      <span>
        UrduSpeech<small>Administration</small>
      </span>
    </span>
  );
}

function Navigation({ path, dismiss }: { path: string; dismiss?: () => void }) {
  return (
    <>
      <div className="ops-nav-brand">
        <Link
          onClick={dismiss}
          href="/admin"
          aria-label="UrduSpeech administration overview"
        >
          <Identity />
        </Link>
        {dismiss && (
          <button
            type="button"
            className="ops-drawer-close"
            onClick={dismiss}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        )}
      </div>
      <nav className="ops-navigation" aria-label="Administration">
        {(["Workspace", "Operations", "System"] as const).map((group) => (
          <div key={group}>
            <p>{group}</p>
            {group === "Workspace" && (
              <Link
                href="/admin"
                onClick={dismiss}
                aria-current={path === "/admin" ? "page" : undefined}
              >
                <LayoutDashboard size={18} />
                Overview
              </Link>
            )}
            {sectionIds
              .filter((id) => adminSections[id].group === group)
              .map((id) => {
                const Icon = icons[id],
                  href = "/admin/" + id;
                return (
                  <Link
                    key={id}
                    href={href}
                    onClick={dismiss}
                    aria-current={path === href ? "page" : undefined}
                  >
                    <Icon size={18} />
                    {adminSections[id].title}
                  </Link>
                );
              })}
          </div>
        ))}
      </nav>
      <div className="ops-nav-footer">
        <a href="/studio">
          <ArrowLeft size={17} aria-hidden="true" /> Back to Studio
        </a>
      </div>
    </>
  );
}

type AccessState =
  | { kind: "loading" | "anonymous" | "denied" | "error" }
  | { kind: "allowed"; session: AdminSession };

export function OperatorShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const selectedUser = useSearchParams()?.get("user") ?? null;
  const [state, setState] = useState<AccessState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [checkingAgain, setCheckingAgain] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const headingId = path.split("/")[2] || "";
  const title = isAdminSection(headingId)
    ? adminSections[headingId].title
    : "Overview";
  const destination = operatorReturnPath(path, selectedUser);
  const signIn =
    "/auth/sign-in?next=" + encodeURIComponent(signInDestination(destination));

  useEffect(() => {
    let controller: AbortController | undefined;
    function conceal() {
      controller?.abort();
      setCheckingAgain(true);
    }
    function verify() {
      conceal();
      if (document.visibilityState === "hidden") return;
      const current = new AbortController();
      controller = current;
      api<AdminSession>("/v1/admin/session", { signal: current.signal })
        .then((session) => {
          if (current.signal.aborted) return;
          setState(
            session.admin ? { kind: "allowed", session } : { kind: "denied" },
          );
          setCheckingAgain(false);
        })
        .catch((e: unknown) => {
          if (current.signal.aborted) return;
          setState({
            kind:
              e instanceof ApiError && e.status === 401
                ? "anonymous"
                : e instanceof ApiError && e.status === 403
                  ? "denied"
                  : "error",
          });
        });
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) verify();
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") verify();
      else conceal();
    }
    function revoke(event: Event) {
      const { detail } = event as CustomEvent<LostOperatorAccess>;
      if (detail !== "denied" && detail !== "anonymous") return;
      controller?.abort();
      setState({ kind: detail });
    }
    verify();
    window.addEventListener("focus", verify);
    window.addEventListener(operatorAccessLost, revoke);
    window.addEventListener("pagehide", conceal);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", verify);
      window.removeEventListener(operatorAccessLost, revoke);
      window.removeEventListener("pagehide", conceal);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [attempt]);

  useEffect(() => {
    drawer.current?.close();
  }, [path]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 851px)");
    function resize() {
      if (desktop.matches) drawer.current?.close();
    }
    desktop.addEventListener("change", resize);
    return () => desktop.removeEventListener("change", resize);
  }, []);

  async function signOut() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      await api("/v1/auth/sign-out", mutation("POST", {}));
      setState({ kind: "anonymous" });
      window.location.replace("/auth/sign-in");
    } catch {
      setSignOutError(true);
      setSigningOut(false);
    }
  }

  if (state.kind !== "allowed") {
    const loading = state.kind === "loading",
      error = state.kind === "error",
      denied = state.kind === "denied";
    return (
      <div className="ops-console ops-access">
        <main id="main" className="ops-access-card">
          <Identity />
          <span className="ops-access-icon">
            <LockKeyhole size={21} aria-hidden="true" />
          </span>
          <h1>
            {loading
              ? "Checking access…"
              : error
                ? "Access check unavailable"
                : denied
                  ? "Administrator access required"
                  : "Sign in to administration"}
          </h1>
          <p role="status">
            {loading
              ? "Verifying your session."
              : error
                ? "We couldn’t verify your session. Try again to open the dashboard."
                : denied
                  ? "This account can use Studio. Sign in with an operator account to open administration."
                  : "Use your UrduSpeech operator account to continue."}
          </p>
          {!loading && (
            <div className="ops-access-actions">
              {error ? (
                <button
                  type="button"
                  className="ops-primary"
                  onClick={() => {
                    setState({ kind: "loading" });
                    setAttempt((v) => v + 1);
                  }}
                >
                  Try again
                </button>
              ) : (
                <a className="ops-primary" href={signIn}>
                  {denied ? "Switch account" : "Sign in"}
                </a>
              )}
              <a className="ops-secondary" href="/studio">
                Back to Studio
              </a>
            </div>
          )}
        </main>
      </div>
    );
  }
  return (
    <SessionContext.Provider value={state.session}>
      <div className="ops-console ops-frame">
        <aside className="ops-sidebar">
          <Navigation path={path} />
        </aside>
        <dialog
          ref={drawer}
          className="ops-drawer"
          aria-label="Admin menu"
          onClose={() => menuButton.current?.focus()}
          onClick={(e) => {
            if (e.target === e.currentTarget) drawer.current?.close();
          }}
        >
          <div>
            <Navigation path={path} dismiss={() => drawer.current?.close()} />
          </div>
        </dialog>
        <div className="ops-workspace">
          <header className="ops-topbar">
            <div className="ops-location">
              <button
                type="button"
                ref={menuButton}
                className="ops-menu-button"
                aria-label="Open navigation"
                aria-haspopup="dialog"
                onClick={() => drawer.current?.showModal()}
              >
                <Menu size={21} />
              </button>
              <Link href="/admin">Administration</Link>
              <ChevronRight size={14} aria-hidden="true" />
              <span>{title}</span>
            </div>
            <div className="ops-account">
              <span>
                <ShieldCheck size={16} aria-hidden="true" />
                Operator
              </span>
              <button
                type="button"
                aria-label="Sign out"
                title="Sign out"
                disabled={signingOut}
                onClick={signOut}
              >
                <LogOut size={17} />
              </button>
            </div>
          </header>
          <main id="main" tabIndex={-1} className="ops-main">
            {signOutError && (
              <p className="ops-banner" role="alert">
                Sign-out failed. Try again.
              </p>
            )}
            {checkingAgain && <p role="status">Verifying access…</p>}
            <div hidden={checkingAgain} inert={checkingAgain}>
              {children}
            </div>
          </main>
        </div>
      </div>
    </SessionContext.Provider>
  );
}
