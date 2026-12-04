"use client";

import { PublicPage } from "@/components/public-site";
import { useEffect } from "react";
import { logFrontend } from "@/lib/frontend-logs";
import { reportError } from "@/lib/sentry";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  useEffect(() => {
    logFrontend("frontend.render_failed", {}, error);
    reportError(error);
  }, [error]);
  return (
    <PublicPage mainClassName="account-page">
      <div className="public-container account-compact">
        <section className="account-panel">
          <h1>This page could not load</h1>
          <p>
            Try loading it again. Your saved projects remain in your account.
          </p>
          <button className="button" onClick={reset}>
            Try again
          </button>
        </section>
      </div>
    </PublicPage>
  );
}
