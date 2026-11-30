import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import {
  AdminRenderFeedback,
  ContactInbox,
  ModalAccounts,
  PaymentReviews,
  ServiceSettings,
  UserDirectory,
} from "../components/admin/sections";
import {
  readUserDetail,
  reconcileDirectoryUsers,
  refreshExpandedUser,
} from "../components/admin/sections/user-directory";
import { ApiError } from "../lib/api";
import type { AdminUser } from "../lib/contracts";

test("each route gets a named subsection, initial loading status and refresh control", () => {
  for (const [element, title] of [
    [h(UserDirectory, { fresh: true }), "Account lookup"],
    [h(ContactInbox), "Incoming messages"],
    [h(AdminRenderFeedback), "Submitted reviews"],
    [h(PaymentReviews, { fresh: true }), "Awaiting verification"],
    [h(ModalAccounts, { fresh: true }), "Provider accounts"],
    [h(ServiceSettings, { fresh: true }), "Configuration values"],
  ] as const) {
    const html = renderToStaticMarkup(element);
    assert.match(html, /<section[^>]+aria-labelledby=/);
    assert.match(html, new RegExp(`<h2[^>]*>${title}</h2>`));
    assert.match(html, /role="status"[^>]*>Loading/);
    assert.match(html, /<button[^>]*>Refresh [^<]+<\/button>/);
    assert.doesNotMatch(html, /<h1\b|No accounts are listed/);
  }
});

test("fresh-only sections lead a returning operator back to their own route", () => {
  for (const [section, component] of [
    ["users", UserDirectory],
    ["payments", PaymentReviews],
    ["compute", ModalAccounts],
    ["settings", ServiceSettings],
  ] as const) {
    const stale = renderToStaticMarkup(h(component, { fresh: false }));
    assert.ok(stale.includes(`href="/auth/sign-in?next=/admin/${section}"`));
    assert.doesNotMatch(stale, /next=\/studio\/admin/);
    assert.doesNotMatch(
      renderToStaticMarkup(h(component, { fresh: true })),
      /Sign in again/,
    );
  }
  assert.match(
    renderToStaticMarkup(h(ModalAccounts, { fresh: false })),
    /<button[^>]*disabled[^>]*>Add Modal account/,
  );
});

test("a linked user search is trimmed, bounded to the API limit and rendered as text", () => {
  const q = '  <owner & "team">+' + "a".repeat(220);
  const html = renderToStaticMarkup(
    h(
      SearchParamsContext.Provider,
      { value: new URLSearchParams({ q }) },
      h(UserDirectory, { fresh: true }),
    ),
  );
  assert.match(html, /type="search"/);
  assert.ok(
    html.includes(
      'value="&lt;owner &amp; &quot;team&quot;&gt;+' +
        "a".repeat(200 - '<owner & "team">+'.length) +
        '"',
    ),
  );
  assert.doesNotMatch(html, /<owner /);
});

test("an overview user link opens one account and offers the full directory", () => {
  const html = renderToStaticMarkup(
    h(
      SearchParamsContext.Provider,
      {
        value: new URLSearchParams({
          user: "ea7db8e5-9d7d-4444-9999-3d236cfcd12f",
          q: "ignored",
        }),
      },
      h(UserDirectory, { fresh: false }),
    ),
  );
  assert.match(html, /Loading user details/);
  assert.ok(
    html.includes(
      encodeURIComponent(
        "/admin/users?user=ea7db8e5-9d7d-4444-9999-3d236cfcd12f",
      ),
    ),
  );
  assert.match(html, /href="\/admin\/users"[^>]*>Back to all users</);
  assert.doesNotMatch(html, /Search users|ignored/);
});

test("invalid direct user IDs cannot fall back to browsing or form an API path", () => {
  const html = renderToStaticMarkup(
    h(
      SearchParamsContext.Provider,
      {
        value: new URLSearchParams({ user: "../settings" }),
      },
      h(UserDirectory, { fresh: true }),
    ),
  );
  assert.match(html, /role="alert"[^>]*>[^<]*Invalid user link/);
  assert.doesNotMatch(html, /Search users|Loading users|\.\.\/settings/);
});

test("a confirmed missing user replaces a cached detail, while other failures stay retryable", async (t) => {
  const user = { id: "id", email: "fixture@example.test" };
  const responses = [
    Response.json({ user }),
    Response.json({ code: "USER_NOT_FOUND" }, { status: 404 }),
    Response.json({ code: "UNAVAILABLE" }, { status: 503 }),
    Response.json({ code: "OTHER_RESOURCE_NOT_FOUND" }, { status: 404 }),
  ];
  const signal = new AbortController().signal;
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, init: RequestInit) => {
      assert.equal(path, "/api/backend/v1/admin/users/id");
      assert.equal(init.signal, signal);
      return responses.shift()!;
    },
  );
  let cached = await readUserDetail("id", signal);
  assert.deepEqual(cached?.user, user);
  cached = await readUserDetail("id", signal);
  assert.equal(cached, null);
  await assert.rejects(readUserDetail("id", signal), ApiError);
  await assert.rejects(readUserDetail("id", signal), ApiError);
});

test("late list reads cannot restore a missing account or an outdated plan badge", () => {
  const user: AdminUser = {
    id: "user",
    email: "fixture@example.test",
    name: "Fixture",
    emailVerified: true,
    blocked: false,
    createdAt: "2026-11-30T12:00:00Z",
    lastLoginAt: null,
    plan: { code: "free", name: "Free", endsAt: null },
  };
  const updated = {
    ...user,
    plan: { ...user.plan, name: "Creator", code: "creator" },
  };
  const rows = [user, { ...user, id: "missing" }];
  const snapshots = new Map<string, AdminUser | null>([
    ["missing", null],
    [user.id, updated],
  ]);
  assert.deepEqual(reconcileDirectoryUsers(rows, snapshots, "all"), [updated]);
  assert.deepEqual(reconcileDirectoryUsers(rows, snapshots, "free"), []);
});

test("refresh reloads each expanded detail once, and a closed row catches up when reopened", () => {
  const seen = { current: 7 };
  let reads = 0;
  const load = () => {
    reads++;
  };
  refreshExpandedUser(true, 7, seen, load);
  assert.equal(
    reads,
    0,
    "the initial detail read is already owned by the read hook",
  );
  refreshExpandedUser(true, 8, seen, load);
  refreshExpandedUser(true, 8, seen, load);
  assert.equal(reads, 1);
  refreshExpandedUser(false, 9, seen, load);
  refreshExpandedUser(false, 10, seen, load);
  assert.equal(reads, 1);
  refreshExpandedUser(true, 10, seen, load);
  assert.equal(reads, 2);
});
