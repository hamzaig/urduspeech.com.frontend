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
      h(UserDirectory, { fresh: true }),
    ),
  );
  assert.match(html, /Loading user details/);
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
