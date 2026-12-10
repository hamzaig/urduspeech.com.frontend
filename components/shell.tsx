"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FolderOpen,
  Plus,
  SlidersHorizontal,
  Wallet,
  LogOut,
  Settings,
  Menu,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, mutation, explain, ApiError } from "@/lib/api";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { FeedbackCenter } from "@/components/feedback-dialog";
import { FeedbackAvailable } from "@/lib/feedback";
import type { Session } from "@/lib/contracts";
const links = [
  { href: "/studio", label: "My projects", icon: FolderOpen },
  { href: "/studio/new", label: "New upload", icon: Plus },
  { href: "/studio/billing", label: "Plan & minutes", icon: Wallet },
  { href: "/studio/settings", label: "My defaults", icon: SlidersHorizontal },
];
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/studio/admin") return children;
  return <StudioShell path={path}>{children}</StudioShell>;
}

function StudioShell({
  path,
  children,
}: {
  path: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const projectRoute = path.startsWith("/studio/projects/");
  const [navOpen, setNavOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const navButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setNavOpen(false);
  }, [path]);
  useEffect(() => {
    if (!navOpen) return;
    function outside(event: PointerEvent | FocusEvent) {
      if (
        event.target instanceof Node &&
        !header.current?.contains(event.target)
      )
        setNavOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setNavOpen(false);
        navButton.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [navOpen]);
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [admin, setAdmin] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    let live = true;
    api<Session>("/v1/session")
      .then(async (s) => {
        if (live) {
          setSession(s);
          setCheckingSession(false);
        }
        const owner = await api<{ admin: boolean }>("/v1/admin/session").catch(
          () => ({ admin: false }),
        );
        if (live) setAdmin(owner.admin);
      })
      .catch((e) => {
        if (live && (!(e instanceof ApiError) || e.status !== 401))
          setError(explain(e));
        if (live) setCheckingSession(false);
      });
    return () => {
      live = false;
    };
  }, []);
  const viewingAs = session?.impersonation;
  async function exitUserView() {
    setSigningOut(true);
    setError("");
    try {
      await api("/v1/admin/impersonation", mutation("DELETE", {}));
      window.location.assign("/admin/users");
    } catch (e) {
      setError(explain(e));
      setSigningOut(false);
    }
  }
  async function signOut() {
    if (viewingAs) return exitUserView();
    setSigningOut(true);
    setError("");
    try {
      await api("/v1/auth/sign-out", mutation("POST", {}));
      setSession(null);
      setAdmin(false);
      router.push("/auth/sign-in");
      router.refresh();
    } catch (e) {
      setError(explain(e));
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <div className="app-shell">
      <header
        ref={header}
        className={"studio-header" + (projectRoute ? " project-nav" : "")}
      >
        <div className="studio-header-inner">
          <Brand studio />
          {projectRoute && (
            <button
              type="button"
              ref={navButton}
              className="studio-menu-trigger secondary"
              aria-expanded={navOpen}
              aria-controls="studio-navigation"
              onClick={() => setNavOpen((open) => !open)}
            >
              <Menu size={18} aria-hidden="true" />
              Menu
            </button>
          )}
          <nav
            id="studio-navigation"
            aria-label="Studio navigation"
            data-open={navOpen || undefined}
          >
            {links.map(({ href, label, icon: Icon }) => {
              const active =
                path === href ||
                (href === "/studio" && path.startsWith("/studio/projects/"));
              return (
                <Link
                  key={href}
                  href={href}
                  className={"nav-link " + (active ? "active" : "")}
                  aria-current={
                    active ? (path === href ? "page" : "location") : undefined
                  }
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </Link>
              );
            })}
            {admin && (
              <a href="/admin" className="nav-link">
                <Settings size={18} aria-hidden="true" />
                Operations
              </a>
            )}
            {projectRoute && session && (
              <button
                className="project-mobile-signout text-button"
                disabled={signingOut}
                onClick={signOut}
              >
                <LogOut size={16} />
                Sign out
              </button>
            )}
          </nav>
          <div className="workspace-account">
            <ThemeToggle />
            {session && !viewingAs && <FeedbackCenter />}
            {session ? (
              <button
                className="text-button"
                disabled={signingOut}
                onClick={signOut}
              >
                <LogOut size={16} aria-hidden="true" />
                {viewingAs
                  ? "Exit user view"
                  : signingOut
                    ? "Signing out…"
                    : "Sign out"}
              </button>
            ) : !checkingSession ? (
              <Link href="/auth/sign-in" className="text-button">
                Sign in
              </Link>
            ) : null}
          </div>
        </div>
      </header>
      <div className="app-main">
        {viewingAs && (
          <div role="status" className="service-notice">
            You are viewing the studio as <strong>{viewingAs.email}</strong>.
            Changes you make here happen in their account.{" "}
            <button
              type="button"
              className="text-button"
              disabled={signingOut}
              onClick={() => void exitUserView()}
            >
              Exit user view
            </button>
          </div>
        )}
        {error && (
          <div role="status" className="service-notice">
            {error}
          </div>
        )}
        <main id="main" tabIndex={-1}>
          <FeedbackAvailable.Provider value={!!session && !viewingAs}>
            {children}
          </FeedbackAvailable.Provider>
        </main>
        <footer className="studio-footer">
          <nav aria-label="Service information">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/refunds">Payments</Link>
            <Link href="/supported-formats">Formats</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
