// Run against local next dev with playwright-core on NODE_PATH and Chrome installed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = process.env.STUDIO_TEST_URL ?? "http://127.0.0.1:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));

test("the wizard stops on a rejected recording and the operator can explain it before any Generate attempt", async () => {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? "chrome",
  });
  try {
    const page = await browser.newPage({ bypassCSP: true });
    const userId = "10000000-0000-4000-8000-000000000001";
    const uploadId = "10000000-0000-4000-8000-000000000002";
    const date = "2026-01-01T10:00:00Z";
    const plan = {
      name: "Free",
      code: "free",
      slug: "free",
      maxRenderHeight: 720,
    };
    const fixtures = {
      session: { userId },
      "admin/session": { admin: true, fresh: true },
      usage: { plan },
      "me/defaults": {
        outputVariant: "urdu",
        bilingualOrder: "urdu-first",
        glossary: [],
      },
      "caption-presets": { presets: [] },
      "public/upload-policy": { plans: [], formats: [] },
      [`admin/users/${userId}`]: {
        user: {
          id: userId,
          email: "fixture@example.test",
          name: "Fixture",
          emailVerified: true,
          createdAt: date,
          plan,
        },
        counts: {
          projects: 1,
          uploads: 1,
          failedUploads: 1,
          incompleteUploads: 0,
        },
        usage: {
          consumedSeconds: 0,
          allowanceSeconds: 60,
          remainingSeconds: 60,
        },
        recentUploadRejections: [
          { uploadId, rejectedAt: date, errorCode: "INVALID_STREAM" },
        ],
        jobs: {},
        recentJobs: [],
        payments: [],
      },
    };
    let checks = 0;
    let creates = 0;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const prefix = "/api/backend/v1/";
      if (!url.pathname.startsWith(prefix)) return route.continue();
      const path = url.pathname.slice(prefix.length);
      if (path === "projects" && route.request().method() === "POST") creates++;
      if (path === "projects/fixture/audio-tracks") {
        checks++;
        return route.fulfill({
          json: {
            mediaId: "fixture",
            audioTracks: [],
            requiredAction: null,
            selectedTrack: null,
            errorCode: "INVALID_STREAM",
          },
        });
      }
      if (path in fixtures) return route.fulfill({ json: fixtures[path] });
      return route.fulfill({ status: 404, json: { code: "NOT_FOUND" } });
    });

    await page.goto(origin + "/studio/new");
    const picker = page.locator('input[type="file"]');
    await picker.setInputFiles({
      name: "photo.mov",
      mimeType: "video/quicktime",
      buffer: Buffer.from("89504e470d0a1a0a0000000d", "hex"),
    });
    await page.getByText(/this file is an image/i).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Upload and continue" })
        .isDisabled(),
      true,
    );
    assert.equal(creates, 0);
    await picker.setInputFiles({
      name: "recording.mov",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("000000146674797071742020", "hex"),
    });
    await page.getByRole("checkbox").check();
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll("button")).some(
        (button) =>
          button.textContent.includes("Upload and continue") &&
          !button.disabled,
      ),
    );

    await page.clock.install();
    await page.goto(origin + "/studio/new?project=fixture");
    const readiness = page.locator(".media-readiness");
    await readiness.getByText(/couldn’t read this recording/i).waitFor();
    assert.match(
      await readiness.innerText(),
      /export a fresh copy with audio/i,
    );
    assert.equal(
      await readiness
        .getByRole("link", { name: "Upload another recording" })
        .getAttribute("href"),
      "/studio/new",
    );
    for (let step = 1; step < 5; step++) {
      await page.getByRole("button", { name: /^Next:/ }).click();
    }
    assert.equal(
      await page
        .getByRole("button", { name: "Upload needs attention", exact: true })
        .isDisabled(),
      true,
    );
    const settledChecks = checks;
    await page.clock.fastForward(10_000);
    assert.equal(checks, settledChecks);

    await page.goto(origin + "/admin/users?user=" + userId);
    await page.getByText("Caption generation has not started.").waitFor();
    const rejection = page.getByRole("listitem").filter({ hasText: uploadId });
    await rejection.waitFor({ timeout: 5000 });
    assert.match(await rejection.innerText(), /couldn’t read this recording/i);
    assert.match(
      await rejection.innerText(),
      /export a fresh copy with audio/i,
    );
  } finally {
    await browser.close();
  }
});
