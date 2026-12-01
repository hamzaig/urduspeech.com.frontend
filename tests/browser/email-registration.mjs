// Run against local Next with playwright-core on NODE_PATH and Chrome installed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = process.env.STUDIO_TEST_URL ?? "http://127.0.0.1:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const email = "pending@example.test";

async function localPage(handler, run) {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
  });
  try {
    const page = await browser.newPage({ bypassCSP: true });
    page.setDefaultTimeout(8000);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const prefix = "/api/backend/v1/";
      if (!url.pathname.startsWith(prefix)) return route.continue();
      return handler(
        route,
        url.pathname.slice(prefix.length),
        url.searchParams,
      );
    });
    await run(page);
  } finally {
    await browser.close();
  }
}

test("registration and expired verification links lead to an explicit resend and separate sign-in", async () => {
  let verifications = 0,
    resends = 0;
  await localPage(
    (route, path) => {
      if (path === "auth/providers")
        return route.fulfill({ json: { google: false } });
      if (path === "auth/register")
        return route.fulfill({ json: { ok: true } });
      if (path === "auth/sign-in")
        return route.fulfill({
          status: 401,
          json: { code: "EMAIL_VERIFICATION_REQUIRED" },
        });
      if (path === "auth/verify-email") {
        verifications++;
        return route.request().postDataJSON().token === "fresh"
          ? route.fulfill({ json: { ok: true } })
          : route.fulfill({
              status: 400,
              json: { code: "VERIFICATION_LINK_EXPIRED" },
            });
      }
      if (path === "auth/resend-verification") {
        assert.deepEqual(route.request().postDataJSON(), { email });
        resends++;
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    },
    async (page) => {
      await page.goto(origin + "/auth/register");
      await page.getByLabel("Your name").fill("Registration fixture");
      await page.getByLabel("Email address").fill(email);
      await page
        .getByLabel("Password", { exact: true })
        .fill("example-test-password");
      await page.getByRole("button", { name: "Create account" }).click();
      const resend = page.getByRole("link", { name: /new verification link/i });
      await resend.waitFor();
      assert.doesNotMatch(
        await page.locator("main").innerText(),
        /verification link sent/i,
      );
      await page.goto(origin + "/auth/sign-in");
      await page.getByLabel("Email address").fill(email);
      await page
        .getByLabel("Password", { exact: true })
        .fill("example-test-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: /verify your email/i })
        .waitFor();
      await resend.waitFor();
      await page.goto(origin + "/verify-email");
      const verify = page.getByRole("button", { name: "Verify email" });
      await page
        .getByRole("alert")
        .filter({ hasText: /incomplete/i })
        .waitFor();
      assert.equal(await verify.isDisabled(), true);
      await page.goto(origin + "/verify-email?token=expired");
      assert.equal(verifications, 0);
      await verify.click();
      await page
        .getByRole("alert")
        .filter({ hasText: /expired/i })
        .waitFor();
      await resend.click();
      await page.waitForURL(origin + "/auth/resend-verification");
      await page.getByLabel("Email address").fill(email);
      await page
        .getByRole("button", { name: /send verification link/i })
        .click();
      await page.getByText(/if this email.*awaiting verification/i).waitFor();
      assert.equal(resends, 1);
      await page.goto(origin + "/verify-email?token=fresh");
      await verify.click();
      await page.getByText(/email verified/i).waitFor();
      assert.equal(verifications, 2);
      assert.equal(new URL(page.url()).pathname, "/auth/verify-email");
      await page
        .locator(".auth-links")
        .getByRole("link", { name: "Sign in", exact: true })
        .click();
      await page.waitForURL(origin + "/auth/sign-in");
    },
  );
});

test("pending directory entries stay read-only and become a single account after verification", async () => {
  const pending = {
    name: "Registration fixture",
    email,
    createdAt: "2026-01-21T12:00:00Z",
  };
  const user = {
    ...pending,
    id: "00000000-0000-4000-8000-000000000001",
    emailVerified: true,
    blocked: false,
    lastLoginAt: null,
    plan: { code: "free", name: "Free", endsAt: null },
  };
  let verified = false;
  const accountRequests = [];
  await localPage(
    (route, path, query) => {
      if (path === "admin/session")
        return route.fulfill({ json: { admin: true, fresh: true } });
      if (path === "admin/users") {
        const showPending =
          !verified &&
          ["all", "unverified"].includes(query.get("filter") ?? "all");
        return route.fulfill({
          json: {
            users:
              verified && query.get("filter") !== "unverified" ? [user] : [],
            pendingRegistrations: showPending ? [pending] : [],
            totals: {
              users: Number(verified),
              pendingRegistrations: Number(!verified),
              paid: 0,
              blocked: 0,
            },
            nextBefore: null,
            nextBeforeKey: null,
          },
        });
      }
      if (path.startsWith("admin/users/")) accountRequests.push(path);
      return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    },
    async (page) => {
      await page.goto(origin + "/admin/users");
      const row = page.getByRole("article").filter({ hasText: email });
      await row.waitFor();
      assert.match(await row.innerText(), /awaiting email verification/i);
      assert.equal(await row.locator("button, a, summary").count(), 0);
      await page.getByLabel("Filter users").selectOption("free");
      await row.waitFor({ state: "detached" });
      await page.getByLabel("Filter users").selectOption("unverified");
      await row.waitFor();
      verified = true;
      await page.getByRole("button", { name: "Refresh users" }).click();
      await row.waitFor({ state: "detached" });
      await page.getByLabel("Filter users").selectOption("all");
      await page.locator("summary").filter({ hasText: email }).waitFor();
      assert.equal(await page.getByText(email, { exact: true }).count(), 1);
      assert.deepEqual(accountRequests, []);
    },
  );
});
