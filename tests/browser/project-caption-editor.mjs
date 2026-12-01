// Run against local next dev with playwright-core on NODE_PATH and Chrome installed.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = process.env.STUDIO_TEST_URL ?? "http://127.0.0.1:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const fileId = "10000000-0000-4000-8000-000000000000";

function recording() {
  // Six seconds of synthetic 8-bit PCM for the real media clock and seek control.
  const wav = Buffer.alloc(44 + 48000, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(48000, 40);
  return wav;
}

for (const mobile of [false, true]) {
  test(`Studio caption edits, versions and export selection on ${mobile ? "touch" : "keyboard"}`, async () => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL ?? "chrome",
    });
    try {
      const page = await browser.newPage({
        viewport: mobile
          ? { width: 360, height: 800 }
          : { width: 1280, height: 900 },
        hasTouch: mobile,
        bypassCSP: true,
      });
      page.setDefaultTimeout(30000);
      const pair = (urdu, english) =>
        mobile ? english + "\n" + urdu : urdu + "\n" + english;
      const lines = [
        pair("آج موسم", "Today again"),
        pair("پھر آج", "Again today"),
      ];
      const original = {
        schemaVersion: "1",
        id: "v1",
        projectId: "draft",
        sourceVersionId: "source",
        parentTrackId: null,
        version: 1,
        isHead: true,
        headTrackId: "v1",
        etag: '"v1"',
        content: {
          schemaVersion: "1",
          policyVersion: "test",
          variant: "bilingual",
          mediaDurationMs: 6000,
          timingReady: true,
          plainText: lines.join("\n\n"),
          qa: { defects: [], fallback: 0, matched: 0, uncertain: 0 },
          cues: lines.map((text, i) => ({
            text,
            position: i,
            startMs: i * 3000,
            endMs: i * 3000 + 2400,
            sourceStart: i === 0 ? 0 : 8,
            sourceEnd: i === 0 ? 7 : 14,
            fallback: false,
            confidence: 1,
            granularity: "phrase",
          })),
        },
      };
      const partial = {
        ...original,
        id: "partial",
        content: {
          ...original.content,
          variant: "urdu",
          timingReady: false,
          plainText: "سلام 21% شکریہ",
          cues: [
            {
              ...original.content.cues[0],
              text: "سلام",
              sourceStart: 0,
              sourceEnd: 4,
            },
            {
              ...original.content.cues[1],
              text: "شکریہ",
              sourceStart: 9,
              sourceEnd: 14,
            },
          ],
        },
      };
      let current = original,
        exportVersion,
        saveKey;
      const savedVersions = [original],
        clock = recording();
      await page.route("**/cue-fixture.wav", (route) => {
        const range = /^bytes=(\d+)-(\d*)$/.exec(
          route.request().headers().range ?? "",
        );
        const from = range ? Number(range[1]) : 0,
          to = range?.[2] ? Number(range[2]) : clock.length - 1;
        return route.fulfill({
          status: range ? 206 : 200,
          contentType: "audio/wav",
          headers: {
            "accept-ranges": "bytes",
            ...(range
              ? { "content-range": `bytes ${from}-${to}/${clock.length}` }
              : {}),
          },
          body: clock.subarray(from, to + 1),
        });
      });
      await page.route("**/api/backend/**", async (route) => {
        const req = route.request(),
          path = new URL(req.url()).pathname.replace("/api/backend/v1/", "");
        const json = (body) => route.fulfill({ json: body });
        if (path === "session" || path === "admin/session")
          return json({ admin: false });
        if (path === "usage") return json({ plan: { maxRenderHeight: 720 } });
        if (path === "projects/draft")
          return json({
            id: "draft",
            title: "Synthetic caption project",
            settings: {
              outputVariant: "bilingual",
              bilingualOrder: mobile ? "english-first" : "urdu-first",
            },
          });
        if (path.endsWith("/audio-tracks"))
          return json({
            mediaId: "media",
            selectedTrack: 0,
            requiredAction: null,
            audioTracks: [{ index: 0, codec: "pcm", channels: 1 }],
          });
        if (path.endsWith("/activity"))
          return json({
            uploads: [],
            jobs: [],
            renders: mobile
              ? [{ id: "expired-video", state: "completed" }]
              : [],
            exports: [],
          });
        if (path === "renders/expired-video")
          return route.fulfill({
            status: 410,
            json: { code: "MEDIA_EXPIRED" },
          });
        if (path === "transcripts/source")
          return json({ id: "source", text: "آج موسم پھر آج" });
        if (path.endsWith("/transcripts")) return json({ versions: [] });
        if (path === "caption-presets") return json({ presets: [] });
        if (path.endsWith("/preview"))
          return mobile
            ? route.fulfill({ status: 410, json: { code: "EXPIRED" } })
            : json({
                kind: "video",
                url: origin + "/cue-fixture.wav",
                expiresIn: 60,
              });
        if (path === "projects/draft/caption-tracks")
          return json({
            tracks: [...savedVersions.toReversed(), partial].map((v) => ({
              ...v,
              variant: v.content.variant,
              timingReady: v.content.timingReady,
            })),
          });
        if (path.startsWith("caption-tracks/")) {
          const parent = [...savedVersions, partial].find(
            (v) => path === "caption-tracks/" + v.id,
          );
          assert.ok(parent);
          if (req.method() === "GET")
            return json({
              ...parent,
              isHead: current.id === parent.id,
              headTrackId: current.id,
            });
          assert.equal(req.headers()["if-match"], parent.etag);
          const key = req.headers()["idempotency-key"];
          assert.ok(key);
          if (key === saveKey) return json(current);
          if (parent.id !== current.id) {
            assert.ok(req.postDataJSON().changes);
            return route.fulfill({
              status: 409,
              json: { code: "CAPTION_VERSION_CONFLICT" },
            });
          }
          const body = req.postDataJSON();
          const cues = parent.content.cues.map((c) => {
            const text = (body.replacements ?? []).reduce(
              (v, rule) => v.split(rule.find).join(rule.replace),
              c.text,
            );
            return {
              ...c,
              text,
              ...body.changes?.find((d) => d.position === c.position),
            };
          });
          for (const range of (body.splices ?? []).toReversed()) {
            cues.splice(
              range.at,
              range.remove,
              ...range.cues.map((c) => ({
                ...c,
                granularity: "customer",
                confidence: 1,
                fallback: false,
              })),
            );
          }
          cues.forEach((cue, i) => (cue.position = i));
          const version = parent.version + 1,
            id = "v" + version;
          current = {
            ...parent,
            version,
            id,
            headTrackId: id,
            etag: JSON.stringify(id),
            parentTrackId: parent.id,
            content: { ...parent.content, cues },
          };
          savedVersions.push(current);
          saveKey = key;
          if (!mobile && version === 2)
            return route.fulfill({
              status: 502,
              json: { code: "SERVICE_UNAVAILABLE" },
            });
          return json(current);
        }
        if (path.endsWith("/exports")) {
          exportVersion = req.postDataJSON().trackId;
          return json({
            exports: [
              {
                id: fileId,
                format: "srt",
                variant: "bilingual",
                state: "ready",
                trackId: exportVersion,
                sourceVersionId: "source",
                downloadPath: "/v1/exports/" + fileId + "/download",
              },
            ],
          });
        }
        if (path === "exports/" + fileId + "/download-ticket")
          return json({
            action: "https://download.example.test/v1/downloads/stream",
            ticket: "a".repeat(43),
            expiresIn: 60,
          });
        return route.fulfill({
          status: 404,
          json: { code: "FIXTURE_ROUTE_UNKNOWN" },
        });
      });
      await page.route(
        "https://download.example.test/v1/downloads/stream",
        (route) =>
          route.fulfill({
            headers: {
              "content-disposition": 'attachment; filename="captions.srt"',
            },
            body: "synthetic download",
          }),
      );
      await page.goto(origin + "/studio/projects/draft");
      const row = (n) =>
        page
          .getByRole("list", { name: "Caption lines" })
          .getByRole("listitem")
          .nth(n - 1);
      const act = (el) => (mobile ? el.tap() : el.press("Enter"));
      const split = page.getByRole("button", {
        name: "Split at playhead",
        exact: true,
      });
      const roleToClear = row(1).getByRole("textbox", {
        name: mobile ? /English/ : /Urdu/,
      });
      const roleText = await roleToClear.inputValue();
      await roleToClear.fill("");
      await act(page.getByRole("button", { name: "Save caption changes" }));
      await page.getByText(/Keep one line for each language/).waitFor();
      assert.equal(savedVersions.length, 1);
      await roleToClear.fill(roleText);
      assert.ok(
        await page
          .getByRole("button", { name: "Save caption changes" })
          .isDisabled(),
      );
      await act(split);
      await page.getByText(/Move the playhead inside/).waitFor();
      if (mobile)
        await page
          .getByRole("spinbutton", { name: "Playhead (s)" })
          .fill("1.2");
      else {
        const seek = page.getByRole("slider", { name: "Seek" });
        await page.waitForFunction(
          () => document.querySelector("video")?.duration > 5,
        );
        await seek.press("Home");
        for (let i = 0; i < 24; i++) await seek.press("ArrowRight");
      }
      await act(split);
      await page.getByText("3 lines", { exact: true }).waitFor();
      assert.equal(
        await row(2).getByRole("textbox", { name: /Urdu/ }).inputValue(),
        "موسم",
      );
      const find = page.getByText("Find and replace", { exact: true });
      await act(find);
      await page
        .getByRole("textbox", { name: "Find text", exact: true })
        .fill("آج");
      await page
        .getByRole("textbox", { name: "Replace with", exact: true })
        .fill("$&");
      await page.getByText("2 occurrences", { exact: true }).waitFor();
      await act(page.getByRole("button", { name: "Replace all", exact: true }));
      await page
        .getByText("Replaced 2 occurrences.", { exact: true })
        .waitFor();
      await act(page.getByRole("button", { name: "Export", exact: true }));
      if (mobile) {
        await page
          .getByText("Your saved MP4 has expired.", { exact: true })
          .waitFor();
        assert.equal(
          await page
            .getByRole("button", { name: "Download MP4", exact: true })
            .count(),
          0,
        );
      }
      assert.ok(
        await page
          .getByRole("button", { name: "Prepare subtitle files" })
          .isDisabled(),
      );
      await act(page.getByRole("button", { name: "Back to captions" }));
      const save = page.getByRole("button", { name: "Save caption changes" });
      await act(save);
      if (!mobile) {
        await page
          .getByRole("alert")
          .filter({ hasText: /service is unavailable/i })
          .waitFor();
        await act(save);
      }
      await page.getByText("Caption changes saved.", { exact: true }).waitFor();
      assert.equal(savedVersions.length, 2);
      assert.deepEqual(
        current.content.cues.map((c) => [
          c.position,
          c.startMs,
          c.endMs,
          c.text,
        ]),
        [
          [0, 0, 1200, pair("$&", "Today")],
          [1, 1200, 2400, pair("موسم", "again")],
          [2, 3000, 5400, pair("پھر $&", "Again today")],
        ],
      );
      await act(row(2).getByRole("button", { name: /join/i }));
      await act(save);
      await page.getByText("Caption changes saved.", { exact: true }).waitFor();
      assert.equal(
        current.content.cues[1].text,
        pair("موسم پھر $&", "again Again today"),
      );
      assert.equal(current.parentTrackId, "v2");
      await page
        .getByRole("combobox", { name: "Caption track" })
        .selectOption("v1");
      await page.waitForFunction(
        () =>
          document.querySelector('textarea[aria-label="Caption 1, Urdu"]')
            ?.value === "آج موسم",
      );
      assert.equal(
        await row(1).getByRole("textbox", { name: /Urdu/ }).inputValue(),
        "آج موسم",
      );
      const urdu = row(1).getByRole("textbox", { name: /Urdu/ });
      await urdu.fill("آج موسم ٹھیک");
      await act(save);
      await page.getByText(/A newer version is available/).waitFor();
      assert.equal(await urdu.inputValue(), "آج موسم ٹھیک");
      page.once("dialog", (dialog) => dialog.accept());
      await page
        .getByRole("combobox", { name: "Caption track" })
        .selectOption("v3");
      await page.waitForFunction(
        () =>
          document.querySelector('textarea[aria-label="Caption 1, Urdu"]')
            ?.value === "$&",
      );
      await page.getByRole("button", { name: "Split at playhead" }).waitFor();
      await act(page.getByRole("button", { name: "Export", exact: true }));
      await act(page.getByRole("button", { name: "Prepare subtitle files" }));
      const download = page.waitForEvent("download");
      await act(page.getByRole("button", { name: "Download SRT" }));
      assert.equal((await download).suggestedFilename(), "captions.srt");
      assert.equal(exportVersion, "v3");
      if (mobile) {
        await act(page.getByRole("button", { name: "Close export" }));
        await act(page.getByText("Find and replace", { exact: true }));
        const findText = page.getByRole("textbox", {
          name: "Find text",
          exact: true,
        });
        const replacement = page.getByRole("textbox", {
          name: "Replace with",
          exact: true,
        });
        for (let i = 1; i <= 17; i++) {
          await findText.fill(i === 1 ? "Today" : "tag" + (i - 1));
          await replacement.fill("tag" + i);
          await act(
            page.getByRole("button", { name: "Replace all", exact: true }),
          );
        }
        await page
          .getByText(/Save your current edits before running Replace all again/)
          .waitFor();
        assert.equal(
          await row(1)
            .getByRole("textbox", { name: /English/ })
            .inputValue(),
          "tag16",
        );
        await act(save);
        await page
          .getByText("Caption changes saved.", { exact: true })
          .waitFor();
        await page
          .getByRole("combobox", { name: "Caption track" })
          .selectOption("partial");
        await page.waitForFunction(
          () => document.querySelector(".line-text")?.value === "سلام",
        );
        await act(row(1).getByRole("button", { name: /join/i }));
        await page
          .getByText(/Transcript text between these captions has no timing/)
          .waitFor();
        assert.ok(await save.isDisabled());
        assert.equal(await row(2).getByRole("textbox").inputValue(), "شکریہ");
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
    } finally {
      await browser.close();
    }
  });
}
